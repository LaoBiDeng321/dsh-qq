import path from 'node:path'
import { renderCardSegment } from '../qq/cards.mjs'
import { faceSafeCut, faceText } from '../qq/faces.mjs'

export function segmentText(segment, selfUin, replyQuotes = null, atNames = null, filePaths = null) {
    if (segment === null || typeof segment !== 'object') return ''
    switch (segment.type) {
        case 'text': return String(segment.data?.text ?? '')
        case 'at': {
            const id = String(segment.data?.qq ?? '')
            if (id === 'all') return '@全体成员'
            const given = String(segment.data?.name ?? '').trim()
            const named = String(atNames?.get(id) ?? given).trim()
            if (id === String(selfUin)) return `@${named === '' ? '你' : named}`
            return `@${named === '' ? id : named}`
        }
        case 'face': return faceText(segment.data?.id)
        case 'mface': {
            // QQ 商城表情自带可读文案（如「[狗头]」），有就直接用，不再只有一个 [表情包]。
            const text = String(segment.data?.text ?? '').trim()
            return text === '' ? '[表情]' : `[${text}]`
        }
        case 'image': return '[图片]'
        case 'record': return '[语音]'
        case 'video': return '[视频]'
        case 'file': {
            // 统一结构：[文件，文件头解析出的类型，带后缀文件名，本地路径]。
            // 类型以文件头为准（比如后缀 PNG 实际是 ZIP，就报 ZIP 压缩包），不靠扩展名猜内容。
            const original = String(segment.data?.name ?? segment.data?.file ?? '').trim()
            const info = filePaths?.get?.(segment)
            const local = String((typeof info === 'string' ? info : info?.path) ?? '').trim()
            const kind = typeof info === 'object' && info !== null ? String(info.type ?? '').trim() : ''
            const savedName = typeof info === 'object' && info !== null ? String(info.name ?? '').trim() : ''
            const name = savedName || original || (local === '' ? '' : path.basename(local))
            if (local === '') return name === '' ? '[文件]' : `[文件，${kind || '类型未知'}，${name}]`
            return `[文件，${kind || '类型未知'}，${name || path.basename(local)}，${local}]`
        }
        case 'reply': {
            // replyQuotes: 由调用方用 get_msg 查好的「被回复的那条」的可读文本。
            const quote = replyQuotes?.get(String(segment.data?.id ?? ''))
            if (typeof quote === 'string' && quote !== '') return quote
            const summary = String(segment.data?.summary ?? '').trim()
            return summary === '' ? '[回复]' : `[回复 ${summary}]`
        }
        case 'forward': return '[合并转发]'
        case 'poke': return '[窗口抖动]'
        case 'inline_keyboard': return '[交互按钮]'
        case 'json':
        case 'xml':
        case 'ark':
        case 'markdown':
        case 'flash_file': {
            const card = renderCardSegment(segment)
            return card === null ? `[${segment.type}]` : `\n${card}\n`
        }
        default: {
            // 认不出的段：SnowLuma 会给 [type]；我们额外把自带的 text/summary 也带上。
            const text = String(segment.data?.text ?? segment.data?.summary ?? '').trim()
            return text === '' ? `[${segment.type}]` : `[${segment.type}] ${text}`
        }
    }
}

export function renderMessage(message, selfUin, imageIds = [], replyQuotes = null, atNames = null, filePaths = null) {
    const segments = Array.isArray(message) ? message : []
    const pending = [...imageIds]
    const parts = segments.map((segment) => {
        if (segment?.type === 'image') {
            const id = pending.shift()
            return id === undefined ? '[图片]' : `[图片 ${id}]`
        }
        return segmentText(segment, selfUin, replyQuotes, atNames, filePaths)
    })
    return parts.join('').trim()
}

export function inQuietHours(knobs, now = new Date()) {
    if (knobs.quietHours?.enabled !== true) return false
    const parse = value => {
        const match = /^(\d{1,2}):(\d{2})$/.exec(String(value ?? ''))
        return match === null ? null : Number(match[1]) * 60 + Number(match[2])
    }
    const start = parse(knobs.quietHours.start)
    const end = parse(knobs.quietHours.end)
    if (start === null || end === null || start === end) return false
    const cur = now.getHours() * 60 + now.getMinutes()
    return start < end ? (cur >= start && cur < end) : (cur >= start || cur < end)
}

function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * 群聊触发词命中：只判断有没有命中，绝不动原句。
 * 中文词按子串匹配；ASCII 词（deepseek/ds）按词边界、忽略大小写，避免 words/kids 误唤醒；
 * 多个命中取最长（长触发词优先于短触发词）。
 */
export function matchedTrigger(knobs, text) {
    const hay = String(text ?? '')
    let best = ''
    for (const raw of knobs.access?.triggerNames ?? []) {
        const name = String(raw ?? '')
        if (name === '') continue
        let hit = false
        if (/^[\x20-\x7e]+$/.test(name)) {
            const pattern = new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(name)}(?![A-Za-z0-9_])`, 'i')
            hit = pattern.test(hay)
        }
        else hit = hay.includes(name)
        if (hit && name.length > best.length) best = name
    }
    return best
}

function mentionsMe(post, selfUin) {
    const segments = Array.isArray(post.message) ? post.message : []
    return segments.some(segment => segment?.type === 'at' && String(segment?.data?.qq ?? '') === String(selfUin))
}

function mentionsOther(post, selfUin) {
    const segments = Array.isArray(post.message) ? post.message : []
    return segments.some(segment => {
        if (segment?.type !== 'at') return false
        const qq = String(segment?.data?.qq ?? '')
        return qq !== 'all' && qq !== String(selfUin)
    })
}

/**
 * 群聊唤醒判定：被 @ 才唤醒；触发词只在消息没有 @ 别人时生效——
 * 「@某人 大肥鱼怎么了」是说给别人听的，可以进上下文，但不能唤醒机器人。
 */
export function groupWakeDecision(post, selfUin, trigger) {
    if (mentionsMe(post, selfUin)) return true
    if (mentionsOther(post, selfUin)) return false
    return trigger !== ''
}

const MERGED_BUBBLE_CHARS = 3500

/** 按行切成气泡（「一句一条」），单行超长再按字数切；不做合并。 */
export function splitLines(text, size) {
    const clean = String(text ?? '').trim()
    if (clean === '') return []
    const width = Math.max(1, Number(size) || 0)
    const parts = []
    for (const line of clean.split(/\r?\n/).map(part => part.trim()).filter(part => part !== '')) {
        if (line.length <= width) { parts.push(line); continue }
        let rest = line
        while (rest !== '') {
            // 长行里也不能把 [捂脸] 这种会被还原成 QQ 表情的标记拆成两半。
            const cut = faceSafeCut(rest, width)
            parts.push(rest.slice(0, cut))
            rest = rest.slice(cut)
        }
    }
    return parts
}

export function chunksOf(text, size, max) {
    const clean = String(text ?? '').trim()
    if (clean === '') return []
    const width = Math.max(1, Number(size) || 0)
    const limit = Math.max(1, Number(max) || 0)
    // 先按行分条（「一句一条」），单行超长再按字数切。
    const parts = splitLines(clean, width)
    if (parts.length <= limit) return parts
    // 超过气泡上限时全部合并发送，不再静默截断；合并后过长再按安全长度切。
    const packed = []
    let current = ''
    for (const line of parts) {
        if (line.length > MERGED_BUBBLE_CHARS) {
            if (current !== '') { packed.push(current); current = '' }
            let rest = line
            while (rest !== '') {
                const cut = faceSafeCut(rest, MERGED_BUBBLE_CHARS)
                packed.push(rest.slice(0, cut))
                rest = rest.slice(cut)
            }
            continue
        }
        if (current === '') { current = line; continue }
        if (current.length + 1 + line.length <= MERGED_BUBBLE_CHARS) { current += `\n${line}`; continue }
        packed.push(current)
        current = line
    }
    if (current !== '') packed.push(current)
    return packed
}
