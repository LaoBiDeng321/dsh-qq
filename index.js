import path from 'node:path'
import os from 'node:os'
import { ChatBridge, OUTBOUND_KEY } from './lib/chat/chat.mjs'
import { HandoverManager } from './lib/chat/handover.mjs'
import { RequestSizeMeter } from './lib/chat/request_size.mjs'
import { MessageBuffer, formatLine } from './lib/chat/buffer.mjs'
import { QuietBacklog, QUIET_BACKLOG_FILE } from './lib/chat/quiet_backlog.mjs'
import { Captioner } from './lib/qq/caption.mjs'
import { loadKnobs, loadWorkspaceKnobs, watchKnobs } from './lib/config/knobs.mjs'
import { describe, log, setLogDir } from './lib/log.mjs'
import { OneBot } from './lib/qq/onebot.mjs'
import { Stickers } from './lib/qq/stickers.mjs'
import { makeEmbedder } from './lib/qq/embed.mjs'
import { downloadInboundFile, detectInboundFileKind } from './lib/qq/inbox.mjs'
import { PendingEvents, decideEvent, describeEvent, eventKey, eventRoom, eventRoomKey, eventsWanted, isSelfPoke } from './lib/wake/events.mjs'
import { WakeScheduler } from './lib/wake/schedule.mjs'
import { RandomWakeScheduler, isSilentReply } from './lib/wake/random-wake.mjs'
import { SleepWakeScheduler } from './lib/wake/sleep-wake.mjs'
import { register_settings_api } from './lib/config/settings-api.mjs'
import { NapukettoRuntime } from './lib/runtime/napuketto.mjs'
import { segmentText, renderMessage, inQuietHours, matchedTrigger, groupWakeDecision, splitLines, chunksOf } from './lib/chat/message_rules.mjs'
import { createOutbound } from './lib/chat/outbound.mjs'
import { with_chat_header } from './lib/chat/chat_header.mjs'
import { role_of, private_allowed, ROLE_ADMIN } from './lib/chat/roles.mjs'

export { segmentText, renderMessage, matchedTrigger, groupWakeDecision, splitLines, chunksOf }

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

export function apply(ctx, config = {}) {
    const stateDir = String(config.stateDir ?? DEFAULT_STATE_DIR).replace(/\\/g, '/')
    setLogDir(path.join(stateDir, 'logs'))
    log('plugin: 启动', `stateDir=${stateDir}`)
    // 宿主热重载时旧实例的 effect 清理不一定会跑，会留下另一条 3001 长连接抢事件。
    // 用一个进程级句柄先掐掉上一次的 bot，保证任何时刻只有一条连接。
    const SHARED = Symbol.for('dsh-qq.singleton')
    const RUNTIME_KEY = Symbol.for('dsh-qq.napuketto-runtime')
    const previous = globalThis[SHARED]
    if (previous !== undefined && previous !== null) {
        try {
            previous.stop()
            log('plugin: 已停掉上一次的 OneBot 连接')
        }
        catch { /* ignore */ }
    }
    const previous_runtime = globalThis[RUNTIME_KEY]
    if (previous_runtime !== undefined && previous_runtime !== null) {
        try { previous_runtime.shutdown_sync?.() }
        catch { /* ignore */ }
    }

    let knobs = loadKnobs(stateDir)
    const bot = new OneBot({ url: knobs.onebot.url, token: knobs.onebot.token, botUin: knobs.onebot.botUin })
    const runtime = new NapukettoRuntime({
        state_dir: stateDir,
        on_connection: async ({ url, token, botUin }) => {
            await bot.reconfigure({ url, token, botUin })
        },
    })
    globalThis[RUNTIME_KEY] = runtime
    register_settings_api(ctx, stateDir, {
        runtime,
        get_connected: () => bot.connected === true,
    })
    const stickerDir = String(knobs.stickers?.dir ?? DEFAULT_STICKER_DIR).replace(/\\/g, '/')
    const stickers = new Stickers({ dir: stickerDir })
    try {
        const count = stickers.load().entries.length
        log('stickers: 库已就绪', `${count} 张`, stickerDir)
    }
    catch (error) { log('stickers: 库不可用（收发图会退化成纯文字）', describe(error)) }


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
    const groupNames = new Map()
    const privateNames = new Map()

    const resolveGroupRef = async (id, knownName = '') => {
        let name = String(knownName ?? '').trim()
        if (name === '') name = groupNames.get(id) ?? ''
        if (name === '') {
            try {
                const info = await bot.call('get_group_info', { group_id: Number(id), no_cache: true }, 5000)
                name = String(info?.group_name ?? info?.groupName ?? '').trim()
            }
            catch (error) { log('event: 获取群名失败', id, describe(error)) }
        }
        if (name !== '') groupNames.set(id, name)
        return { type: 'group', id, name }
    }

    /** 唤醒抬头用：尽量查最新群名/私聊昵称，查不到就只用号码，不阻塞唤醒。 */
    const resolveWakeRef = async (ref) => {
        if (ref === null || typeof ref !== 'object') return ref
        const id = String(ref.id ?? '')
        if (ref.type === 'group') return resolveGroupRef(id, ref.name ?? '')
        if (ref.type !== 'private') return ref
        let name = String(ref.name ?? '').trim()
        if (name === '') name = privateNames.get(id) ?? ''
        if (name === '') {
            try {
                const info = await bot.call('get_stranger_info', { user_id: Number(id) }, 3000)
                name = String(info?.nickname ?? '').trim()
            }
            catch (error) { log('wake: 获取私聊昵称失败', id, describe(error)) }
        }
        if (name !== '') privateNames.set(id, name)
        return { type: 'private', id, name }
    }

    const { sendImage, recall, poke, sendFile, deliver } = createOutbound({ bot, stateDir, knobsFor })


    const scheduler = new WakeScheduler({
        stateDir,
        resolveRef: resolveWakeRef,
        getKnobs: (ref) => knobsFor(ref),
        wake: async (ref, prompt) => {
            if (bridge.handover?.isActive(ref) === true) return
            const reply = await bridge.turn(ref, prompt)
            if (reply !== '') await deliver(ref, reply)
        },
    })
    // 本茬实例的出站函数发布到进程级盒子：插件热重载后宿主会话里残留的旧工具闭包
    // 通过 ChatBridge.outbound() 现取这里，打到新 bot 上，而不是已经 stop 的旧 bot。
    globalThis[OUTBOUND_KEY] = {
        bot,
        sendImage,
        sendFile,
        recall,
        poke,
        lastSender: (refId) => recentSender.get(String(refId)) ?? '',
        scheduler,
    }
    // 请求体测量器要早于 ChatBridge / HandoverManager 创建并安装：
    // 它监听宿主 llm/stream 并用 AsyncLocalStorage 标记 QQ 会话，外层包住 fetch 记录真实 outbound body 字节峰值。
    // 交给 bridge 后每轮 runTurn 开始清零；交给 handover 后在回合结束时读取本回合峰值用于 7 MiB 阈值判断。
    const requestSize = new RequestSizeMeter()
    requestSize.install(ctx)
    const bridge = new ChatBridge(ctx, (ref) => knobsFor(ref), {
        stickers, sendImage, sendFile, recall, poke, embed, scheduler, requestMeter: requestSize,
        lastSender: (refId) => recentSender.get(String(refId)) ?? '',
    })
    // HandoverManager 与 bridge 共用同一个 requestSize 实例和串行队列：
    // 一轮回复结束后由 bridge.turn -> handover.afterTurn 检查阈值；命中后旧窗口整理、归档，再建新窗口接手。
    const handover = new HandoverManager({ ctx, bridge, getKnobs: (ref) => knobsFor(ref), deliver, requestMeter: requestSize })
    bridge.handover = handover
    // 免打扰期间收到的消息不丢：先按房间攒起来，等这个房间醒来（作息·起床或免打扰结束）再拼进唤醒提示。
    const quietBacklog = new QuietBacklog({ file: path.join(stateDir, QUIET_BACKLOG_FILE) })
    let sleepWake = null
    const randomWake = new RandomWakeScheduler({
        stateDir,
        getKnobs: (ref) => knobsFor(ref),
        isQuiet: (ref) => inQuietHours(knobsFor(ref)) || bot.connected !== true || sleepWake?.suppresses_random(ref) === true,
        resolveRef: resolveWakeRef,
        wake: async (ref, prompt) => {
            if (bridge.handover?.isActive(ref) === true) return { sent: false }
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
        resolve_ref: resolveWakeRef,
        quiet_backlog: quietBacklog,
        wake: async (ref, prompt, options = {}) => {
            const imageParts = Array.isArray(options.imageParts) ? options.imageParts : []
            if (bridge.handover?.isActive(ref) === true) {
                // 交接进行中：带着积压消息的唤醒不能丢，交给接替窗口的初始提示词。
                if (Number(options.quietEntries ?? 0) > 0) bridge.handover.defer(ref, prompt, imageParts)
                return { sent: false }
            }
            const reply = await bridge.turn(ref, prompt, imageParts)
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
        if (bridge.handover?.isActive(ref) === true) {
            bridge.handover.defer(ref, prompt, imageParts)
            randomWake.noteActivity(ref)
            return ''
        }
        const reply = await bridge.turn(ref, prompt, imageParts, { accumulate: true })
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
                if (ref.name !== '') {
                    if (group) groupNames.set(ref.id, ref.name)
                    else privateNames.set(ref.id, ref.name)
                }

                if (group) {
                    if (!(localKnobs.access.groups ?? []).map(String).includes(ref.id)) return
                }
                else if (!private_allowed(localKnobs, ref.id)) return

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
                const who = post.sender?.card || post.sender?.nickname || String(post.user_id ?? ref.id)
                const line = formatLine(ref, who, text)
                if (inQuietHours(localKnobs)) {
                    // 免打扰期间只攒「醒着时也能唤醒」的消息：私聊每条都算唤醒；
                    // 群聊须命中 @ 或触发名，其余消息直接丢弃，不进积压，
                    // 避免起床唤醒把一堆本来不该回应的内容拼进上下文。
                    const wake_capable = !group || groupWakeDecision(post, selfUin, trigger)
                    if (!wake_capable) {
                        log('in: 免打扰时段，未命中唤醒条件，不攒', ref.type, ref.id, line.slice(0, 60))
                        return
                    }
                    const queued = quietBacklog.push(ref, { line, imageParts, messageId: post.message_id })
                    log('in: 免打扰时段，已攒起', ref.type, ref.id, `${queued} 条`, line.slice(0, 60))
                    return
                }

                if (group && post.user_id !== undefined && String(post.user_id) !== String(selfUin)) {
                    recentSender.set(String(ref.id), String(post.user_id))
                }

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
                if (!private_allowed(localKnobs, peer)) return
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
            // 主动唤醒（事件触发）只对管理员私聊生效；群聊与访客私聊只被动回复，
            // 事件降级为「只记录」，等这个房间下一次真实回合再拼进上下文。
            if (plan.wake && role_of(localKnobs, ref) !== ROLE_ADMIN) {
                plan.wake = false
                plan.reason = 'guest_passive'
            }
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
                    const promptInjection = knobsFor(ref)?.promptInjection
                    const reply = await bridge.turn(ref, with_chat_header(ref, String(probe.text ?? '在吗'), Date.now(), promptInjection))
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
        handover.dispose()
        requestSize.dispose()
        bridge.disposeAll()
        if (globalThis[RUNTIME_KEY] === runtime) {
            runtime.shutdown_sync()
            delete globalThis[RUNTIME_KEY]
        }
        if (globalThis[SHARED] === bot) delete globalThis[SHARED]
        if (globalThis[OUTBOUND_KEY]?.bot === bot) delete globalThis[OUTBOUND_KEY]
    })
}

// hmr probe 23:24:38
