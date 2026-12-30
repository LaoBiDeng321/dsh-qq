/**
 * QQ 富媒体卡片（OneBot 的 json / xml / ark 等消息段）→ 给模型看的可读文本。
 *
 * 上游送来的卡片正文往往是一整段 JSON 或 XML：真正的内容分散在 prompt 和
 * meta 的各个 section 里（detail_1 / news / music / contact ...），而不是只有
 * 一个标题。这里做两件事：
 * 1. 递归提取所有有意义的文字字段（标题、描述、标签、分享者、链接、QQ 号……）；
 * 2. 跳过 token、config、appid、图片地址等内部字段，避免把提示词撑爆。
 * 解析失败时退回原始文本，至少不再只剩一个 [json] / [xml]。
 */

const MAX_CARD_CHARS = 6000
const MAX_FIELD_CHARS = 1200
const MAX_FIELDS = 80

const FIELD_LABELS = {
    prompt: '提示',
    title: '标题',
    desc: '描述',
    des: '描述',
    text: '文本',
    summary: '摘要',
    brief: '摘要',
    tag: '标签',
    tags: '标签',
    nickname: '昵称',
    nick: '昵称',
    name: '名称',
    contact: '联系方式',
    url: '链接',
    jumpUrl: '链接',
    jumpurl: '链接',
    qqdocurl: '原始链接',
    musicUrl: '音频链接',
    musicurl: '音频链接',
    sourceUrl: '来源链接',
    sourceurl: '来源链接',
    link: '链接',
    href: '链接',
    uin: 'QQ号',
    qq: 'QQ号',
    source: '来源',
    from: '来源',
    sourceName: '来源应用',
    sourcename: '来源应用',
    appName: '应用',
    appname: '应用',
    fileName: '文件名',
    filename: '文件名',
    file_name: '文件名',
    tagName: '标签',
    tag_name: '标签',
    forwardMessage: '附带内容',
    forwardmessage: '附带内容',
    pcJumpUrl: '电脑端链接',
    pcjumpurl: '电脑端链接',
    legacyUrl: '旧版链接',
    legacyurl: '旧版链接',
    button: '按钮',
    address: '地址',
    lat: '纬度',
    lng: '经度',
    from_account: '来源账号',
    song_id: '歌曲ID',
    mini_app_id: '小程序ID',
    miniAppId: '小程序ID',
    mini_app_type: '小程序类型',
    miniAppType: '小程序类型',
    applet_source: '小程序来源',
    appletSource: '小程序来源',
    feed_id: '动态ID',
    feedId: '动态ID',
    creat_time: '创建时间',
    poster_tiny_id: '发布者',
    uint64_peer_account: '对端账号',
    enum_relation_type: '关系类型',
    aio_media_id: '媒体ID',
    picNum: '图片数量',
    picnum: '图片数量',
    isVideo: '视频',
    isvideo: '视频',
    type: '类型',
}

const INTERNAL_KEYS = new Set([
    'app', 'appid', 'app_id', 'app_type', 'apptype', 'bizsrc', 'ver', 'view',
    'config', 'extra', 'extraapps', 'actiondata', 'actiondata_a', 'token',
    'ctime', 'scene', 'shareorigin', 'sharetemplateid', 'sharetemplatedata',
    'showlittletail', 'gamepoints', 'gamepointsurl',
    'msg_seq', 'msgseq', 'msg_id', 'msgid', 'resid', 'appid_', 'app_type_',
    'needsharecallback', 'force_share', 'forceshare',
    'action', 'flag', 'source_msg_id', 'sourcemsgid', 'serviceid', 'templateid',
    'sourcead', 'bthirdappforward', 'bthirdappforwardforbackendswitch',
    'legacyversion', 'legacytoast', 'sourcelogo',
    // 卡片里给 QQ 客户端排版用的尺寸/开关，不是内容。
    'height', 'width', 'autosize', 'collect', 'reply', 'round', 'forward',
])

const IMAGE_KEY_RE = /(icon|avatar|preview|photo|cover|thumb|banner|image|img|pic)/i

function labelOf(key) {
    if (key === '') return '内容'
    return FIELD_LABELS[key] ?? FIELD_LABELS[String(key).toLowerCase()] ?? key
}

function shouldSkip(key, value) {
    if (!key) return false
    const lower = String(key).toLowerCase()
    if (INTERNAL_KEYS.has(lower)) return true
    if (IMAGE_KEY_RE.test(lower)) return true
    if (typeof value === 'string') {
        const text = value.trim()
        if (text === '') return true
        if (/^(data:image\/|base64:)/i.test(text)) return true
        // 不在链接字段里的纯图片地址没有阅读价值。
        if (/^https?:\/\/.+\.(png|jpe?g|gif|webp|bmp)(\?|#|$)/i.test(text)
            && !String(key).toLowerCase().includes('url')) return true
    }
    return false
}

function normalizeValue(value) {
    const text = String(value ?? '').replace(/\s+/g, ' ').trim()
    if (text.length <= MAX_FIELD_CHARS) return text
    return `${text.slice(0, MAX_FIELD_CHARS)}…`
}

function parseJsonValue(raw) {
    if (raw !== null && typeof raw === 'object') return raw
    if (typeof raw !== 'string') return null
    const text = raw.replace(/^\uFEFF/, '').trim()
    if (!(text.startsWith('{') || text.startsWith('['))) return null
    try {
        const value = JSON.parse(text)
        return value !== null && typeof value === 'object' ? value : null
    }
    catch {
        return null
    }
}

function pushField(fields, label, value) {
    if (fields.length >= MAX_FIELDS) return
    const text = normalizeValue(value)
    if (label === '' || text === '') return
    fields.push({ label, value: text })
}

function walk(value, key, fields) {
    if (value === null || value === undefined) return
    if (fields.length >= MAX_FIELDS) return

    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
        if (shouldSkip(key, value)) return
        const text = String(value).trim()
        if (text === '') return
        // 少数卡片把内层 JSON 又包了一层字符串。
        if (typeof value === 'string' && (text.startsWith('{') || text.startsWith('['))) {
            const nested = parseJsonValue(text)
            if (nested !== null) {
                walk(nested, key, fields)
                return
            }
        }
        pushField(fields, labelOf(key), text)
        return
    }

    if (Array.isArray(value)) {
        if (value.length === 0) return
        if (value.every(item => typeof item === 'string' || typeof item === 'number')) {
            pushField(fields, labelOf(key), value.join('、'))
            return
        }
        for (const item of value) walk(item, key, fields)
        return
    }

    if (typeof value === 'object') {
        if (key === 'host' && (value.nick || value.nickname || value.uin || value.qq)) {
            const nick = value.nick ?? value.nickname ?? ''
            const uin = value.uin ?? value.qq ?? ''
            pushField(fields, '分享者', `${nick}${uin ? `（${uin}）` : ''}`)
            return
        }
        for (const [childKey, childValue] of Object.entries(value)) {
            if (shouldSkip(childKey, childValue)) continue
            walk(childValue, childKey, fields)
        }
    }
}

function collectCardFields(parsed) {
    const fields = []
    const handled = new Set()
    const addTop = (key) => {
        if (!(key in parsed)) return
        handled.add(key)
        walk(parsed[key], key, fields)
    }

    // 先放最像「一句话内容」的字段，顺序稳定，模型更容易读。
    for (const key of ['prompt', 'title', 'desc', 'text', 'summary', 'brief']) addTop(key)

    if (parsed.meta !== null && typeof parsed.meta === 'object') {
        handled.add('meta')
        for (const section of Object.values(parsed.meta)) {
            if (section === null || section === undefined) continue
            if (typeof section === 'object') walk(section, '', fields)
            else walk(section, 'meta', fields)
        }
    }

    if (Array.isArray(parsed.kv)) {
        handled.add('kv')
        for (const item of parsed.kv) {
            if (item === null || typeof item !== 'object') continue
            const label = item.key ?? item.name ?? item.title ?? '内容'
            const value = item.value ?? item.text ?? item.content ?? ''
            if (value !== '' && value !== null && value !== undefined) pushField(fields, labelOf(String(label)), value)
        }
    }

    for (const [key, value] of Object.entries(parsed)) {
        if (handled.has(key) || key === 'meta') continue
        if (shouldSkip(key, value)) continue
        walk(value, key, fields)
    }
    return fields
}

function renderFields(fields, header, fallback = '') {
    const lines = [header]
    const seen = new Set()
    for (const field of fields) {
        const identity = `${field.label}\u0000${field.value}`
        if (seen.has(identity)) continue
        seen.add(identity)
        lines.push(`${field.label}：${field.value}`)
    }
    let output = lines.join('\n')
    if (output.length > MAX_CARD_CHARS) output = `${output.slice(0, MAX_CARD_CHARS - 24)}\n…（卡片内容过长，已截断）`
    if (fields.length > 0 || fallback === '') return output
    return `${output}\n${fallback.slice(0, MAX_CARD_CHARS)}`
}

function renderCardObject(parsed, header, rawFallback = '') {
    if (parsed === null || typeof parsed !== 'object') {
        const text = String(rawFallback ?? '').trim()
        return text === '' ? header : `${header}\n${text.slice(0, MAX_CARD_CHARS)}`
    }
    const fields = collectCardFields(parsed)
    const fallback = JSON.stringify(parsed)
    return renderFields(fields, header, fallback)
}

export function renderJsonCard(raw) {
    const parsed = parseJsonValue(raw)
    if (parsed !== null) return renderCardObject(parsed, '[QQ卡片]')
    if (typeof raw === 'string' && raw.trim() !== '') return `[QQ卡片（原始内容）]\n${raw.trim().slice(0, MAX_CARD_CHARS)}`
    return '[QQ卡片]'
}

function decodeXml(value) {
    return String(value ?? '')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
        .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
        .replace(/&amp;/g, '&')
}

const XML_LABELS = {
    title: '标题',
    desc: '描述',
    description: '描述',
    des: '描述',
    summary: '摘要',
    brief: '摘要',
    url: '链接',
    source: '来源',
    sourceurl: '来源链接',
    sourcename: '来源应用',
    qqdocurl: '原始链接',
    musicurl: '音频链接',
    tag: '标签',
    nickname: '昵称',
    uin: 'QQ号',
    qq: 'QQ号',
    text: '文本',
    content: '内容',
    name: '名称',
    prompt: '提示',
}

const XML_SKIP = new Set([
    'appid', 'app', 'app_type', 'bizsrc', 'ctime', 'templateid', 'serviceid', 'resid',
    'action', 'flag', 'ver', 'token', 'sourcemsgid', 'source_msg_id', 'actiondata', 'config',
    'icon', 'avatar', 'preview', 'photo', 'cover', 'thumb', 'banner', 'image', 'img', 'pic',
])

function attrValue(attrs, name) {
    const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(String(attrs ?? ''))
    return match === null ? '' : decodeXml(match[1] ?? match[2] ?? '')
}

export function renderXmlCard(raw) {
    const xml = typeof raw === 'string' ? raw.trim() : ''
    if (xml === '') return '[QQ XML卡片]'
    const fields = []
    const add = (label, value) => {
        const text = normalizeValue(decodeXml(String(value ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')))
        if (text !== '') pushField(fields, label, text)
    }

    const msgAttrs = /<msg\b([^>]*)>/i.exec(xml)
    if (msgAttrs !== null) {
        add('摘要', attrValue(msgAttrs[1], 'brief'))
        add('链接', attrValue(msgAttrs[1], 'url'))
    }
    const sourceAttrs = /<source\b([^>]*)>/i.exec(xml)
    if (sourceAttrs !== null) add('来源', attrValue(sourceAttrs[1], 'name'))

    const tagRe = /<([a-zA-Z][\w:.-]*)(?:\s[^>]*)?>\s*(?:<!\[CDATA\[([\s\S]*?)\]\]>|([^<]*))\s*<\/\1>/g
    let match
    let guard = 0
    while ((match = tagRe.exec(xml)) !== null && guard < 120) {
        guard += 1
        const rawTag = match[1].includes(':') ? match[1].split(':').pop() : match[1]
        const lower = rawTag.toLowerCase()
        if (XML_SKIP.has(lower)) continue
        const value = decodeXml(match[2] ?? match[3] ?? '').trim()
        if (value === '') continue
        add(XML_LABELS[lower] ?? rawTag, value)
    }

    if (fields.length === 0) {
        const cleaned = xml.replace(/<\?xml[^>]*\?>/i, '').replace(/\s+/g, ' ').trim()
        return `[QQ XML卡片]\n${cleaned.slice(0, MAX_CARD_CHARS)}`
    }
    return renderFields(fields, '[QQ XML卡片]')
}

export function renderArkCard(data) {
    const raw = data?.data ?? data
    const parsed = parseJsonValue(raw)
    return renderCardObject(parsed, '[QQ Ark卡片]', typeof raw === 'string' ? raw.trim() : JSON.stringify(raw ?? ''))
}

/**
 * 只负责卡片类消息段；返回 null 表示不是卡片，由调用方走普通占位逻辑。
 */
export function renderCardSegment(segment) {
    if (segment === null || typeof segment !== 'object') return null
    const data = segment.data ?? {}
    switch (segment.type) {
        case 'json':
            return renderJsonCard(data.data ?? data)
        case 'xml':
            return renderXmlCard(data.data ?? data)
        case 'ark':
            return renderArkCard(data)
        case 'markdown': {
            const text = data.content ?? data.text ?? data.data ?? ''
            const body = typeof text === 'string' ? text.trim() : JSON.stringify(text)
            return body === '' ? '[Markdown消息]' : `[Markdown消息]\n${body.slice(0, MAX_CARD_CHARS)}`
        }
        case 'flash_file': {
            const title = data.title ?? data.file_name ?? data.fileName ?? data.name ?? ''
            return String(title).trim() === '' ? '[闪传文件]' : `[闪传文件] ${String(title).trim()}`
        }
        default:
            return null
    }
}
