import path from 'node:path'
import os from 'node:os'
import { pathToFileURL } from 'node:url'
import { ChatBridge } from './lib/chat.mjs'
import { MessageBuffer, formatLine } from './lib/buffer.mjs'
import { Captioner } from './lib/caption.mjs'
import { loadKnobs, loadWorkspaceKnobs, watchKnobs } from './lib/knobs.mjs'
import { describe, log, setLogDir } from './lib/log.mjs'
import { OneBot } from './lib/onebot.mjs'
import { Stickers, toBase64File } from './lib/stickers.mjs'
import { makeEmbedder } from './lib/embed.mjs'
import { toPlainText } from './lib/plain.mjs'
import { renderMarkdownImages } from './lib/render.mjs'
import { downloadInboundFile, detectInboundFileKind } from './lib/inbox.mjs'
import { renderCardSegment } from './lib/cards.mjs'
import { faceSafeCut, faceText } from './lib/faces.mjs'
import { PendingEvents, decideEvent, describeEvent, eventKey, eventRoom, eventRoomKey, eventsWanted, isSelfPoke } from './lib/events.mjs'
import { WakeScheduler } from './lib/schedule.mjs'
import { RandomWakeScheduler, isSilentReply } from './lib/random-wake.mjs'
import { SleepWakeScheduler } from './lib/sleep-wake.mjs'
import { register_settings_api } from './lib/settings-api.mjs'

const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
const DEFAULT_STATE_DIR = process.env.DSH_QQ_STATE_DIR || path.join(DSH_HOME, 'dsh-qq')
const DEFAULT_STICKER_DIR = process.env.DSH_QQ_STICKER_DIR || path.join(DSH_HOME, 'qq-stickers')

export const name = 'dsh-qq'
export const inject = [
    'agents',
    'workspaceRegistry',
    'agentDefaultModel',
    'agentPresets',
    'approval',
    'sessionTitle',
    'sessionPersistence',
    'attachments',
    'llm',
]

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

function inQuietHours(knobs, now = new Date()) {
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

export function apply(ctx, config = {}) {
    const stateDir = String(config.stateDir ?? DEFAULT_STATE_DIR).replace(/\\/g, '/')
    setLogDir(path.join(stateDir, 'logs'))
    log('plugin: 启动', `stateDir=${stateDir}`)
    register_settings_api(ctx, stateDir)

    // 宿主热重载时旧实例的 effect 清理不一定会跑，会留下另一条 3001 长连接抢事件。
    // 用一个进程级句柄先掐掉上一次的 bot，保证任何时刻只有一条连接。
    const SHARED = Symbol.for('dsh-qq.singleton')
    const previous = globalThis[SHARED]
    if (previous !== undefined && previous !== null) {
        try {
            previous.stop()
            log('plugin: 已停掉上一次的 OneBot 连接')
        }
        catch { /* ignore */ }
    }

    let knobs = loadKnobs(stateDir)
    const bot = new OneBot({ url: knobs.onebot.url, token: knobs.onebot.token, botUin: knobs.onebot.botUin })
    const stickerDir = String(knobs.stickers?.dir ?? DEFAULT_STICKER_DIR).replace(/\\/g, '/')
    const stickers = new Stickers({ dir: stickerDir })
    try {
        const count = stickers.load().entries.length
        log('stickers: 库已就绪', `${count} 张`, stickerDir)
    }
    catch (error) { log('stickers: 库不可用（收发图会退化成纯文字）', describe(error)) }

    /** 发一张本地图片；有配文就先发字再发图。 */
    const sendImage = async (ref, file, text = '') => {
        try {
            const localKnobs = knobsFor(ref)
            if (String(text) !== '') await bot.send(ref, localKnobs.reply?.plainMarkdown === false ? String(text) : toPlainText(text))
            // SnowLuma 的 OneBot 层走 segment.data 取字段（segmentPayload 会把 data 摊平），
            // 原来把 base64 字符串直接塞进 data，摊平后 image 段一个字段都没有，就报
            // 1400「requires a file/url source or a complete fast-upload fingerprint」。
            const isRemote = /^https?:\/\//i.test(String(file))
            const segment = { type: 'image', data: { file: isRemote ? String(file) : toBase64File(file) } }
            const action = ref.type === 'group' ? 'send_group_msg' : 'send_private_msg'
            const params = ref.type === 'group'
                ? { group_id: Number(ref.id), message: [segment] }
                : { user_id: Number(ref.id), message: [segment] }
            const result = await bot.call(action, params, 60000)
            const messageId = Number(result?.message_id ?? 0) || 0
            log('out: 图片', ref.type, ref.id, isRemote ? String(file) : path.basename(file), `message_id=${messageId}`)
            return messageId
        }
        catch (error) {
            log('out: 图片发送失败', describe(error))
            return 0
        }
    }

    /** 撤回本机器人刚发的一条消息（OneBot delete_msg）。 */
    const recall = async (ref, messageId) => {
        await bot.call('delete_msg', { message_id: Number(messageId) }, 15000)
        log('out: 撤回', ref.type, ref.id, messageId)
        return true
    }

    /** 戳一戳（OneBot send_poke 自动路由：群聊戳成员，私聊戳对方）。 */
    const poke = async (ref, userId) => {
        const params = ref.type === 'group'
            ? { group_id: Number(ref.id), user_id: Number(userId) }
            : { user_id: Number(userId ?? ref.id) }
        await bot.call('send_poke', params, 15000)
        log('out: 戳一戳', ref.type, ref.id, params.user_id)
        return true
    }

    /** 发一个本地文件（走上传接口，不是消息段）。 */
    const sendFile = async (ref, file, name) => {
        try {
            await bot.sendFile(ref, file, name)
            log('out: 文件', ref.type, ref.id, name ?? path.basename(file))
            return true
        }
        catch (error) {
            log('out: 文件发送失败', describe(error))
            return false
        }
    }

    const embedConfig = { ...(knobs.stickerEmbed ?? {}), ...(config.stickerEmbed ?? {}) }
    const embed = embedConfig.script
        ? makeEmbedder({
            node: embedConfig.node ?? 'node',
            script: embedConfig.script,
            timeoutMs: Number(embedConfig.timeoutMs ?? 30000),
        })
        : null
    const stopWatch = watchKnobs(stateDir, () => {
        const before = JSON.stringify(knobs.wake ?? {})
        knobs = loadKnobs(stateDir)
        log('plugin: config 已重载', before === JSON.stringify(knobs.wake ?? {}) ? '' : '（wake 有变化）')
    })

    // 工作区里的 dsh-qq.json 覆盖公共配置；没写/没文件就沿用公共配置。
    const workspaceDirFor = (ref, base = knobs) => path.join(base.workspaceRoot, base.persona ?? 'default', `${ref.type}-${ref.id}`)
    const knobsFor = (ref) => (ref === undefined || ref === null ? knobs : loadWorkspaceKnobs(knobs, workspaceDirFor(ref)))

    let selfUin = Number(knobs.onebot.botUin ?? 0)

    const sendTextParts = async (ref, parts) => {
        for (const part of parts) {
            try {
                await bot.send(ref, part)
                log('out:', ref.type, ref.id, part.slice(0, 40).replace(/\n/g, ' '))
            }
            catch (error) { log('out: 发送失败', describe(error)) }
        }
    }

    /**
     * 工作型长回复（原始分行分块数超过 maxBubbles）不走气泡：用 markdown-it + 本机 Chrome/Edge 无头模式
     * 渲染成每张不超过约 1100px 高的 PNG 直接发图，避免 QQ 因字太小/图太长看不清。
     * 渲染失败或一张都没发出去时返回 false，交给文字路径兜底。
     */
    const deliverMarkdownImage = async (ref, markdown, localKnobs) => {
        let files = []
        const render = localKnobs?.render ?? {}
        try {
            files = await renderMarkdownImages(markdown, {
                outputDir: path.join(os.tmpdir(), 'dsh-qq-rendered'),
                baseHref: `${pathToFileURL(stateDir).href}/`,
                theme: render.theme,
                width: render.width,
                maxPageHeight: render.maxPageHeight,
                fontSize: render.fontSize,
                paginate: render.paginate,
            })
        } catch (error) {
            log('out: Markdown 渲染成图片失败，回退文字', describe(error))
            return false
        }
        let sent = 0
        for (const file of files) {
            const messageId = await sendImage(ref, file)
            if (messageId === 0) break
            sent += 1
        }
        if (sent === 0) {
            log('out: Markdown 图片一张都没发出去，回退文字', `${files.length} 张`)
            return false
        }
        if (sent < files.length) log('out: Markdown 图片发送不完整', `${sent}/${files.length}`)
        log('out: 长回复已渲染为图片', ref.type, ref.id, `${sent} 张`)
        return true
    }

    const deliver = async (ref, text) => {
        const localKnobs = knobsFor(ref)
        const raw = String(text ?? '').trim()
        if (raw === '') return
        const chunkChars = Number(localKnobs.reply?.chunkChars ?? 1200)
        const maxBubbles = Number(localKnobs.reply?.maxBubbles ?? 5)
        // QQ 气泡不认 Markdown：文字路径发出去之前按开关洗成纯文本（DSH 界面那边是另一条通道，不受影响）。
        const plainMarkdown = localKnobs.reply?.plainMarkdown !== false
        const plain = plainMarkdown ? toPlainText(raw) : raw
        // 长回复图片只在「Markdown 转纯文本」关闭时起效：原始分行分块数超过气泡上限 → 工作型内容，按原始 Markdown 渲染成图片发。
        if (!plainMarkdown && maxBubbles > 0 && splitLines(raw, chunkChars).length > maxBubbles) {
            if (await deliverMarkdownImage(ref, raw, localKnobs)) return
        }
        await sendTextParts(ref, chunksOf(plain, chunkChars, maxBubbles))
    }

    const scheduler = new WakeScheduler({
        stateDir,
        wake: async (ref, prompt) => {
            const reply = await bridge.turn(ref, prompt)
            if (reply !== '') await deliver(ref, reply)
        },
    })
    const bridge = new ChatBridge(ctx, (ref) => knobsFor(ref), {
        stickers, sendImage, sendFile, recall, poke, embed, scheduler,
        lastSender: (refId) => recentSender.get(String(refId)) ?? '',
    })
    let sleepWake = null
    const randomWake = new RandomWakeScheduler({
        stateDir,
        getKnobs: (ref) => knobsFor(ref),
        isQuiet: (ref) => inQuietHours(knobsFor(ref)) || bot.connected !== true || sleepWake?.suppresses_random(ref) === true,
        wake: async (ref, prompt) => {
            const reply = await bridge.turn(ref, prompt)
            if (isSilentReply(reply)) return { sent: false }
            await deliver(ref, reply)
            return { sent: true }
        },
    })
    sleepWake = new SleepWakeScheduler({
        state_dir: stateDir,
        get_knobs: (ref) => knobsFor(ref),
        is_ready: () => bot.connected === true,
        wake: async (ref, prompt) => {
            const reply = await bridge.turn(ref, prompt)
            randomWake.noteActivity(ref)
            if (isSilentReply(reply)) return { sent: false }
            await deliver(ref, reply)
            return { sent: true }
        },
    })
    globalThis[SHARED] = bot

    bot.on('onSelf', uin => { selfUin = Number(uin) })
    let schedulerStarted = false
    bot.on('onStatus', status => {
        // 等 OneBot 连上再装载计时任务：重启后已过点的任务也要连得上 QQ 才能把回复发出去。
        if (status === 'connected' && !schedulerStarted) {
            schedulerStarted = true
            scheduler.start()
            randomWake.start()
            sleepWake.start()
        }
    })

    // wake.log / 冷却或免打扰期间的事件只落盘，等这个房间下一次真实回合再拼进提示词。
    const pendingEvents = new PendingEvents(path.join(stateDir, 'pending-events.json'))
    const lastEventWake = new Map()
    const groupNames = new Map()
    // 每个群最近发言人的 QQ 号：poke 工具默认戳「最近发言的人」，模型不需要知道成员号。
    const recentSender = new Map()

    // 消息节奏：私聊积攒，等用户停手后统一发；群聊触发后与醒着窗口同时起跑，触发消息先进待打包队列，到打包间隔统一打包发送。
    // flush 走自己的串行队列，避免一次发送的多条消息和别的回合抢同一条会话。
    const flush = (ref, text, imageParts) => bridge.queue(`buf:${ref.type}:${ref.id}`, async () => {
        if (text === '') return ''
        const pending = pendingEvents.take(`${ref.type}:${ref.id}`)
        const prompt = pending.length === 0
            ? text
            : `${text}\n\n[你不在场时发生的事]\n${pending.join('\n')}`
        const reply = await bridge.turn(ref, prompt, imageParts)
        if (reply !== '') await deliver(ref, reply)
        randomWake.noteActivity(ref)
        return reply
    })
    const messageBuffer = new MessageBuffer({ getKnobs: (ref) => knobsFor(ref), flush })

    const MEDIA_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' }

    /** 让模型真的「看见」这张图：附件服务会把它变成会话里的图片块。 */
    const admitImage = async (buffer, ext, name) => {
        const mediaType = MEDIA_TYPES[ext]
        if (mediaType === undefined || typeof ctx.attachments?.admitPromptContent !== 'function') return null
        try {
            const parts = await ctx.attachments.admitPromptContent([
                { type: 'image', mediaType, data: buffer.toString('base64'), name: `${name}.${ext}` },
            ])
            return parts.find(part => part?.type === 'image') ?? null
        }
        catch (error) {
            log('stickers: 图片没进会话', describe(error))
            return null
        }
    }

    /** 收到的图片存进表情库，并在消息里留下可引用的 id（模型可以用 sticker_tag 补描述、用 sticker_send 再发）。 */
    const captureImage = async (segment, post) => {
        try {
            const data = segment?.data ?? {}
            let buffer = null
            const urls = []
            if (typeof data.url === 'string' && /^https?:/i.test(data.url)) urls.push(data.url)
            if (buffer === null && typeof data.file === 'string' && data.file !== '') {
                try {
                    const info = await bot.call('get_image', { file: data.file })
                    if (typeof info?.url === 'string' && /^https?:/i.test(info.url)) urls.push(info.url)
                }
                catch (error) { log('stickers: get_image 失败', describe(error)) }
            }
            for (const url of urls) {
                try {
                    const response = await fetch(url)
                    if (!response.ok) continue
                    buffer = Buffer.from(await response.arrayBuffer())
                    break
                }
                catch (error) { log('stickers: 下载失败', describe(error)) }
            }
            if (buffer === null) return null
            const ext = String(data.file ?? 'png').split('.').pop().toLowerCase()
            const from = post.sender?.card || post.sender?.nickname || String(post.user_id ?? '')
            const entry = stickers.capture(buffer, { ext, from })
            const part = await admitImage(buffer, entry.ext, entry.id)
            return { id: entry.id, part }
        }
        catch (error) {
            log('stickers: 收图失败', describe(error))
            return null
        }
    }

    // 启动后补一次「还没有向量」的图（只补缺的，已算过的不会重算；串行，一次一张）。
    setTimeout(() => {
        void bridge.backfillVectors().catch(error => log('sticker: 补向量失败', describe(error)))
    }, 20000)

    /** 查一条被回复的消息，压成一行「[回复 昵称：内容]」；查不到返回空串，由 segmentText 退回 [回复]。 */
    const fetchReplyQuote = async (id) => {
        try {
            const info = await bot.call('get_msg', { message_id: Number(id) }, 3000)
            const quoted = Array.isArray(info?.message) ? info.message : []
            const who = String(info?.sender?.card || info?.sender?.nickname || info?.user_id || '').trim()
            const body = renderMessage(quoted, selfUin).replace(/\s+/g, ' ').trim()
            if (who === '' && body === '') return ''
            const short = body.length > 120 ? `${body.slice(0, 120)}…` : body
            return who === '' ? `[回复：${short}]` : `[回复 ${who}：${short}]`
        }
        catch (error) {
            log('reply: 取被回复的消息失败', id, describe(error))
            return ''
        }
    }

    /** @ 段只带 QQ 号：查一次群名片/昵称（自己的用登录昵称），按「房间 + QQ」缓存。 */
    const atNameCache = new Map()
    const resolveAtName = async (post, qq) => {
        const roomKey = post.message_type === 'group' ? `g:${post.group_id}` : 'private'
        const cacheKey = `${roomKey}:${qq}`
        if (atNameCache.has(cacheKey)) return atNameCache.get(cacheKey)
        let name = ''
        try {
            if (String(qq) === String(selfUin)) {
                const info = await bot.call('get_login_info', {}, 3000)
                name = String(info?.nickname ?? '').trim()
            }
            else if (post.message_type === 'group') {
                const info = await bot.call('get_group_member_info', {
                    group_id: Number(post.group_id), user_id: Number(qq), no_cache: false,
                }, 3000)
                name = String(info?.card || info?.nickname || '').trim()
            }
            else {
                const info = await bot.call('get_stranger_info', { user_id: Number(qq) }, 3000)
                name = String(info?.nickname ?? '').trim()
            }
        }
        catch (error) { log('at: 取昵称失败', qq, describe(error)) }
        if (name !== '') atNameCache.set(cacheKey, name)
        return name
    }

    /** 事件行里的身份：把戳一戳涉及的 QQ 号解析成「名字」，查不到就不标注，保留裸号。 */
    const resolveEventNames = async (ref, post) => {
        const ids = new Set()
        for (const field of ['sender_id', 'target_id', 'user_id']) {
            if (post?.[field]) ids.add(String(post[field]))
        }
        // resolveAtName 只看 message_type / group_id，用房间 ref 伪造一个消息壳即可复用缓存与分支。
        const pseudo = { message_type: ref.type === 'group' ? 'group' : 'private', group_id: ref.id }
        const map = new Map()
        for (const id of ids) {
            const name = await resolveAtName(pseudo, id)
            if (name !== '') map.set(id, name)
        }
        return map
    }

    /** 取文件下载直链；事件里没带 url 就回查一次 get_msg（有的实现只在历史消息里给链接）。 */
    const resolveInboundFileUrl = async (post, segment) => {
        let url = String(segment.data?.url ?? '').trim()
        if (url !== '') return url
        const messageId = Number(post?.message_id ?? 0)
        if (!Number.isFinite(messageId) || messageId <= 0) return ''
        try {
            const info = await bot.call('get_msg', { message_id: messageId }, 5000)
            const list = Array.isArray(info?.message) ? info.message : []
            const fid = String(segment.data?.file_id ?? '').trim()
            const fname = String(segment.data?.name ?? segment.data?.file ?? '').trim()
            const match = list.find((item) => item?.type === 'file'
                && ((fid !== '' && String(item.data?.file_id ?? '') === fid)
                    || (fname !== '' && String(item.data?.name ?? item.data?.file ?? '') === fname)))
            url = String(match?.data?.url ?? '').trim()
        }
        catch (error) { log('file: 回查下载链接失败', describe(error)) }
        return url
    }

    bot.on('onMessage', post => {
        void (async () => {
            try {
                if (post.post_type !== 'message') return
                if (Number(post.self_id) === Number(post.user_id)) return
                const group = post.message_type === 'group'
                const ref = group
                    ? { type: 'group', id: String(post.group_id), name: String(post.group_name ?? '') }
                    : { type: 'private', id: String(post.user_id), name: String(post.sender?.card ?? post.sender?.nickname ?? '') }
                const localKnobs = knobsFor(ref)

                if (group) {
                    if (!(localKnobs.access.groups ?? []).map(String).includes(ref.id)) return
                    if (ref.name !== '') groupNames.set(ref.id, ref.name)
                }
                else if (!(localKnobs.access.owners ?? []).map(String).includes(ref.id)) return

                const imageIds = []
                const imageParts = []
                for (const segment of Array.isArray(post.message) ? post.message : []) {
                    if (segment?.type !== 'image') continue
                    const captured = await captureImage(segment, post)
                    if (captured === null) continue
                    imageIds.push(captured.id)
                    if (captured.part !== null && captured.part !== undefined) imageParts.push(captured.part)
                }

                // 带「回复」的消息：把被回复那条的内容也取出来，别只剩个空回复。
                const replyQuotes = new Map()
                for (const segment of Array.isArray(post.message) ? post.message : []) {
                    if (segment?.type !== 'reply') continue
                    const id = String(segment.data?.id ?? '').trim()
                    if (id === '' || replyQuotes.has(id)) continue
                    const quote = await fetchReplyQuote(id)
                    if (quote !== '') replyQuotes.set(id, quote)
                }

                // @ 段只有 QQ 号：把群名片/昵称查出来，保留原名，不再统一写成 @你 / @QQ号。
                const atNames = new Map()
                for (const segment of Array.isArray(post.message) ? post.message : []) {
                    if (segment?.type !== 'at') continue
                    const qq = String(segment.data?.qq ?? '').trim()
                    if (qq === '' || qq === 'all' || atNames.has(qq)) continue
                    const given = String(segment.data?.name ?? '').trim()
                    const name = given !== '' ? given : await resolveAtName(post, qq)
                    if (name !== '') atNames.set(qq, name)
                }

                // 文件段：下载到本地，用文件头认类型（不信扩展名），按 [文件，类型，文件名，路径] 拼进消息。
                const filePaths = new Map()
                for (const segment of Array.isArray(post.message) ? post.message : []) {
                    if (segment?.type !== 'file') continue
                    const data = segment.data ?? {}
                    const label = String(data.name ?? data.file ?? '').trim()
                    const url = await resolveInboundFileUrl(post, segment)
                    if (url === '') { log('in: 文件没有下载链接', ref.type, ref.id, label); continue }
                    try {
                        const saved = await downloadInboundFile({
                            stateDir, ref, url, name: label, size: data.file_size ?? data.size,
                        })
                        let kind = ''
                        try { kind = await detectInboundFileKind(saved.path) }
                        catch (error) { log('in: 文件类型识别失败', ref.type, ref.id, saved.name, describe(error)) }
                        if (kind === '') kind = '类型未知'
                        filePaths.set(segment, { path: saved.path, name: saved.name, type: kind })
                        log('in: 文件已存', ref.type, ref.id, saved.name, `[${kind}]`, '→', saved.path, `(${saved.size} 字节)`)
                    }
                    catch (error) { log('in: 文件下载失败', ref.type, ref.id, label, describe(error)) }
                }

                const text = renderMessage(post.message, selfUin, imageIds, replyQuotes, atNames, filePaths)
                if (text === '') return
                const trigger = matchedTrigger(localKnobs, text)
                // 群里的普通消息不能直接 return：醒着窗口内要先收进待打包队列，
                // 窗口外该不该丢由 buffer 的 isAwake 决定（这里只做唤醒/免打扰判定）。
                if (inQuietHours(localKnobs)) { log('in: 免打扰时段，丢弃', ref.id, text.slice(0, 30)); return }

                if (group && post.user_id !== undefined && String(post.user_id) !== String(selfUin)) {
                    recentSender.set(String(ref.id), String(post.user_id))
                }

                const who = post.sender?.card || post.sender?.nickname || String(post.user_id ?? ref.id)
                const line = formatLine(ref, who, text)
                log('in:', ref.type, ref.id, line.slice(0, 80))

                // 群：只有被 @（或不含 @ 别人时命中触发名）才算唤醒；唤醒后触发消息先进待打包队列，与醒着窗口同时起跑，
                //     到打包间隔才统一打包发送，窗口内继续收进打包队列。私聊：消息先积攒，等用户停手后再统一发，不直接发模型。
                const wake = group && groupWakeDecision(post, selfUin, trigger)
                randomWake.noteActivity(ref)
                await messageBuffer.push(ref, { line, imageParts, messageId: post.message_id }, { wake })
            }
            catch (error) { log('in: 处理失败', describe(error)) }
        })()
    })

    const resolveGroupRef = async (id, knownName = '') => {
        let name = String(knownName ?? '')
        if (name === '') name = groupNames.get(id) ?? ''
        if (name === '') {
            try {
                const info = await bot.call('get_group_info', { group_id: Number(id), no_cache: true }, 5000)
                name = String(info?.group_name ?? info?.groupName ?? '')
            }
            catch (error) { log('event: 获取群名失败', id, describe(error)) }
        }
        if (name !== '') groupNames.set(id, name)
        return { type: 'group', id, name }
    }

    /**
     * OneBot notice / request 事件入口。
     * wake.on 里的事件走 MessageBuffer，和群消息一样：群聊先开醒着窗口并积攒，到节拍再统一发送；
     * 私聊按 privateGapMs 积攒。wake.log 里的事件只记录，不主动开始回合。
     */
    const handleUpstreamEvent = async post => {
        try {
            if (post === null || typeof post !== 'object') return
            if (post.post_type !== 'notice' && post.post_type !== 'request') return
            // 对方正在输入/讲话（SnowLuma 私聊 notify/input_status）：不是唤醒事件，不进上下文，
            // 只用来把私聊积攒计时往后推，等对方停手后再重新计 privateGapMs。
            if (post.post_type === 'notice' && post.notice_type === 'notify' && post.sub_type === 'input_status') {
                const peer = String(post.user_id ?? '')
                if (peer === '' || peer === String(selfUin)) return
                const ref = { type: 'private', id: peer, name: '' }
                const localKnobs = knobsFor(ref)
                if (!(localKnobs.access.owners ?? []).map(String).includes(peer)) return
                messageBuffer.noteInputStatus(ref, post.event_type)
                return
            }
            const key = eventKey(post)
            if (key === '') return
            // 自己戳别人也会收到 notice，不能当成别人来戳我，否则自己触发自己。
            if (isSelfPoke(post, selfUin)) {
                log('event: 忽略自己发出的戳一戳', post.group_id ?? post.target_id ?? '')
                return
            }
            const now = Date.now()
            const room = eventRoom(post, knobs)
            if (room === null) {
                log('event: 忽略（房间不在白名单或无法归属）', key, post.group_id ?? post.user_id ?? post.operator_id ?? '')
                return
            }
            const localKnobs = knobsFor(room)
            if (!eventsWanted(localKnobs.wake?.on, key) && !eventsWanted(localKnobs.wake?.log, key)) return
            const roomKey = eventRoomKey(room)
            const plan = decideEvent(post, localKnobs, {
                lastWakeAt: lastEventWake.get(roomKey) ?? 0,
                now,
                quiet: inQuietHours(localKnobs),
                selfUin,
            })
            if (plan === null) return
            let ref = plan.ref
            if (ref.type === 'group') ref = await resolveGroupRef(ref.id, ref.name)
            const when = Number(post.time) > 0 ? Number(post.time) * 1000 : now
            // 戳一戳事件的主角是两个 QQ 号，注入前解析成「名字(ID)」，模型不用对着裸号猜人。
            const pokeNames = key === 'notify/poke' ? await resolveEventNames(ref, post) : null
            const detail = describeEvent(post, pokeNames && (id => pokeNames.get(id) ?? ''))
                .replace(/^\[\d{2}:\d{2}\]\s*/, '')
            const line = formatLine(ref, 'QQ 事件', detail, when)

            if (plan.wake) {
                lastEventWake.set(roomKey, now)
                log('event: 唤醒', ref.type, ref.id, key, line.slice(0, 100))
                await messageBuffer.push(ref, { line, imageParts: [], messageId: post.message_id }, { wake: true })
                return
            }

            const dedupeMs = Math.max(0, Number(localKnobs.wake?.logDedupeMs ?? 30000))
            const added = pendingEvents.add(roomKey, line, { tag: key, dedupeMs, at: now })
            log(added ? 'event: 已记录' : 'event: 重复已合并', ref.type, ref.id, key, `(${plan.reason})`, line.slice(0, 100))
        }
        catch (error) { log('event: 处理失败', describe(error)) }
    }

    bot.on('onNotice', post => { void handleUpstreamEvent(post) })
    bot.on('onRequest', post => { void handleUpstreamEvent(post) })

    void bot.start()

    // 没有 QQ 在线时也能验证：config.debugProbe = { text, type, id }
    const probe = config.debugProbe
    if (probe !== undefined && probe !== null) {
        setTimeout(() => {
            void (async () => {
                try {
                    const ref = { type: probe.type === 'group' ? 'group' : 'private', id: String(probe.id ?? '0'), name: '自检' }
                    const reply = await bridge.turn(ref, String(probe.text ?? '在吗'))
                    log('probe: 回复', reply.slice(0, 200))
                }
                catch (error) { log('probe: 失败', describe(error)) }
            })()
        }, 4000)
    }

    // 表情库补描述：config.caption = { enabled, batch, gapMs }
    const captionConfig = { ...(knobs.caption ?? {}), ...(config.caption ?? {}) }
    if (captionConfig.enabled === true) {
        const captioner = new Captioner(ctx, {
            stickers,
            cwd: captionConfig.cwd ?? path.join(knobs.workspaceRoot, 'caption'),
            batch: Number(captionConfig.batch ?? 60),
            gapMs: Number(captionConfig.gapMs ?? 250),
        })
        setTimeout(() => { void captioner.run() }, 8000)
    }
    ctx.effect(() => () => {
        log('plugin: 停止')
        stopWatch()
        scheduler.dispose()
        randomWake.dispose()
        sleepWake.dispose()
        bot.stop()
        messageBuffer.disposeAll()
        bridge.disposeAll()
        if (globalThis[SHARED] === bot) delete globalThis[SHARED]
    })
}

// hmr probe 23:24:38
