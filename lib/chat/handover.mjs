import path from 'node:path'
import { readFileSync, statSync } from 'node:fs'
import { describe, log } from '../log.mjs'
import { isSilentReply } from '../wake/random-wake.mjs'
import { chatDir } from './persona.mjs'
import { with_chat_header } from './chat_header.mjs'

// 上下文占用阈值用百分比（contextPercent，默认 70）；请求体阈值用 MiB（packageMb，默认 7）。
// 这里的 MB 按 1024 * 1024 字节换算。`packageMb` 是早期“会话包体”需求留下的配置字段名，
// 为了兼容已经写进 config.json / dsh-qq.json 的旧配置不改名；它实际比较的是模型请求体字节数，
// 不是磁盘上会话文件的大小，具体口径见 request_size.mjs 和 measure()。
const MB = 1024 * 1024

/**
 * 旧窗口的整理提醒：这是插件触发的内部回合，回复不发给用户。
 * 提示词要求模型先落长期笔记 notes.md，再核对交接内容，最后才提交交接正文。
 * 这样即使新窗口拿不到旧上下文，也能依靠 notes.md（长期事实）+ 交接正文（本次接替所需状态）接手。
 */
export function buildHandoverPrompt(metrics, { ref = null, now = Date.now(), promptInjection = null } = {}) {
    const lines = [
        '【自动交接 · 内部提醒】',
        `当前窗口${metrics.reasons.join('，')}，继续使用可能会出问题，需要切换到新窗口。`,
        '请在结束本轮前做最后一次整理（本轮是内部交接，你的回复不会发给用户）：',
        '1. 整理并更新当前工作区的 notes.md：保留重要事实、约定、待办和未完成事项。',
        '2. 核对给下一个会话窗口的交接内容：目标、关键背景、已完成、未完成、注意事项、下一步，确保新窗口没有旧上下文也能接手。',
        '3. 调用 qq_handover 工具提交交接正文（content）。如果工具不可用，就把交接正文写入工作区的 handover.md。',
        '提交后正常结束本轮即可；插件会在本轮结束后归档这个窗口，并自动开启新窗口，把交接正文和交接期间用户发来的消息一起作为初始提示词发给它。',
    ]
    const prompt = lines.join('\n')
    return ref === null ? prompt : with_chat_header(ref, prompt, now, promptInjection)
}

/**
 * 新窗口的初始提示词：交接正文 + 交接期间累积的用户消息。
 *
 * 新窗口是宿主新建的会话，旧窗口的消息和工具历史都不会带过去；这里显式把交接正文，
 * 以及旧窗口整理期间用户后续发来的消息一起拼成第一条用户消息，让新窗口第一轮就知道
 * 自己该做什么。交接来源为 tool 或 file 时提示可以再读 notes.md 查细节。
 * 没有待处理消息时要求模型只输出 [SILENT]，避免换窗口时凭空发一条招呼消息给用户。
 */
export function buildHandoverStartPrompt({ handover, source = 'tool', pending = [], ref = null, now = Date.now(), promptInjection = null }) {
    const lines = [
        '【新会话窗口 · 接替上一个窗口】',
        '这是一个全新的会话窗口，正在接替上一个窗口。上一个窗口已归档，它的聊天上下文不会带过来；可依赖的是当前工作区的长期笔记 notes.md 和下面的交接内容。',
    ]
    if (source === 'tool' || source === 'file') lines.push('需要细节时可以读取工作区里的 notes.md。')
    if (handover) lines.push('', '--- 交接内容 ---', handover, '--- 交接内容结束 ---')

    if (pending.length > 0) {
        lines.push('', '--- 交接期间用户发来的消息 ---')
        for (const item of pending) {
            lines.push(item.text)
            const images = Array.isArray(item.imageParts) ? item.imageParts.length : 0
            if (images > 0) lines.push(`[附带 ${images} 张图片]`)
        }
        lines.push('--- 消息结束 ---', '')
        lines.push('请直接处理上面这些用户消息并回复（你的回复会自动发到 QQ）。这是本窗口的第一个回合。')
    }
    else {
        lines.push('', '交接期间没有新的用户消息。本次只是交接唤醒：如果不需要立刻给用户发消息，就只输出 [SILENT] 并结束本轮；不要重复打招呼或重述交接。')
    }
    const prompt = lines.join('\n')
    return ref === null ? prompt : with_chat_header(ref, prompt, now, promptInjection)
}

/**
 * 自动交接的两项触发指标（任一严格超过阈值即触发）：
 * - 上下文占用：tokenMeter.contextPressure 给出的当前上下文占用 / 上下文窗口（百分比）。
 *   默认阈值是 70% 而不是 100%。上下文里有一部分内容不参与上下文压缩，不能等占用贴近窗口上限
 *   才收尾；提前在 70% 触发，给未压缩部分、接下来的整理回合和交接正文预留空间，避免窗口直接爆掉。
 * - 模型请求体：这一轮里真正发给模型接口的最大 HTTP body 字节数（见 request_size.mjs），
 *   默认 7 MiB，不是会话文件大小。默认值低于本地 8 MiB 的硬上限，预留 1 MiB 空间，
 *   防止统计口径或边界波动导致请求在整理交接前就被网关拒绝。
 *
 * 交接流程（全程在 bridge 的同聊天串行队列里，避免与普通回合并发写同一个会话）：
 * 1. 正常回复结束后检查阈值；命中后立刻把 phase 置为 writing，后续新消息改为攒进 pending。
 * 2. 在旧窗口紧跟一个内部整理回合：更新 notes.md，整理交接正文，并优先调用 qq_handover 工具提交。
 * 3. 拿到交接正文后归档旧窗口（保留记录，不删除），清掉 bridge 里的会话缓存，在同一工作区 ensure 出新窗口。
 * 4. 把交接正文和 pending 里的用户消息作为新窗口的第一条提示词发过去；新窗口回复照常发送到 QQ。
 * 5. 交接期间如果用户还发来消息，新窗口这一轮回复结束后继续用 pending 里的批次发到新窗口。
 * 失败时回落到当前仍可用的窗口处理 pending，优先保证用户消息不丢。
 */
export class HandoverManager {
    constructor({ ctx, bridge, getKnobs, deliver, requestMeter }) {
        this.ctx = ctx
        this.bridge = bridge
        this.getKnobs = getKnobs
        this.deliver = deliver
        this.requestMeter = requestMeter ?? bridge?.requestMeter ?? null
        this.states = new Map()
        this.archivedSessions = new Set()
        this.disposed = false
    }

    stateFor(ref) {
        const key = this.bridge.key(ref)
        let state = this.states.get(key)
        if (state === undefined) {
            state = { phase: 'idle', pending: [], handoverText: '', acceptTool: false, sessionId: '', metrics: null, startedAt: 0 }
            this.states.set(key, state)
        }
        return state
    }

    isActive(ref) {
        return this.stateFor(ref).phase !== 'idle'
    }

    /** 交接期间用户发来的消息：先攒着，等新窗口建立后一起发。 */
    defer(ref, text, imageParts = []) {
        const state = this.stateFor(ref)
        const content = String(text ?? '')
        if (content === '') return
        const parts = Array.isArray(imageParts) ? [...imageParts] : []
        const at = Date.now()
        // 如果这是一批格式化过的消息行，按时间顺序留在同一个批次里。
        // 这里只做入队，不触发模型回合：此时旧窗口正处在内部整理回合，
        // 直接回复会打断交接，而且旧窗口很快归档，回答也会随旧窗口丢掉。
        state.pending.push({ text: content, imageParts: parts, at })
        log('handover: 交接期间收到用户消息，先攒着', this.bridge.key(ref), `${content.length} 字`)
    }

    /**
     * 旧窗口的模型在整理回合里调用 qq_handover 提交交接正文。
     *
     * 优先用注册工具把正文直接交给插件内存里的 state（不落固定文件）；
     * 只有 phase 为 writing 且 acceptTool 打开时才接受，防止普通聊天或新窗口误调用。
     */
    submitHandover(ref, content) {
        const state = this.stateFor(ref)
        if (state.phase !== 'writing' || state.acceptTool !== true) {
            return { ok: false, note: '现在不是自动交接的整理回合，不需要调用这个工具；正常聊天请直接回复。' }
        }
        const text = String(content ?? '').trim()
        if (text === '') return { ok: false, note: '交接正文不能为空，请把交接内容写进 content 再提交。' }
        state.handoverText = text
        log('handover: 已收到交接工具内容', state.sessionId, `${text.length} 字`)
        return { ok: true, note: `交接已记录（${text.length} 字）。本轮结束会自动开启新窗口，期间用户消息会一起带过去。` }
    }

    /**
     * 一轮正常回复结束后调用。返回是否触发了交接。
     * 触发时同步把 phase 置为 writing，再把真正的交接任务排进该聊天的串行队列。
     *
     * phase 在第一个 await 之后同步置位：后续到达的 turn 会看到 isActive() 为真，
     * 把用户消息转进 defer() 攒起来。真正的交接任务用 void 排进队列，不阻塞当前 turn 的返回；
     * 但队列保证它排在当前回复之后、下一条普通消息之前执行。
     */
    async afterTurn(ref, entry) {
        if (this.disposed) return false
        if (typeof this.bridge.role === 'function' && this.bridge.role(ref) !== 'admin') return false
        if (!entry || typeof entry.sessionId !== 'string') return false
        const state = this.stateFor(ref)
        if (state.phase !== 'idle') return false
        const metrics = await this.measure(ref, entry)
        if (metrics === null || !metrics.exceeded) return false

        state.phase = 'writing'
        state.acceptTool = true
        state.sessionId = entry.sessionId
        state.metrics = metrics
        state.handoverText = ''
        state.startedAt = Date.now()
        log('handover: 超过阈值，准备交接', entry.sessionId, JSON.stringify(metrics))
        void this.bridge.queue(this.bridge.key(ref), () => this.runHandover(ref, state)).catch(error => {
            log('handover: 交接任务异常', describe(error))
        })
        return true
    }

    async measure(ref, entry) {
        const knobs = this.getKnobs(ref) ?? {}
        const cfg = knobs.handover ?? {}
        if (cfg.enabled === false) return null
        // 配置缺省或非法时回落到默认值：上下文 70%，模型请求体 7 MiB。
        // contextPercent 用百分比（1-100）；packageMb 是请求体的 MiB 上限（历史字段名，见文件顶部说明）。
        const contextLimit = positiveNumber(cfg.contextPercent, 70)
        const packageLimit = positiveNumber(cfg.packageMb, 7)

        let pressureTokens = null
        let contextWindow = null
        let percent = null
        // 上下文占用取宿主 tokenMeter 对本轮会话的投影。默认阈值 70% 是刻意低于 100%：
        // 不是所有上下文都会参与上下文压缩，等占用贴到窗口上限就来不及整理，
        // 所以提前触发并把整理回合本身的增量也考虑在内。
        try {
            const meter = this.ctx.get?.('tokenMeter') ?? this.ctx.tokenMeter
            const pressure = meter?.contextPressure?.(entry.agent?.session)
            const tokens = Number(pressure?.pressureTokens)
            const windowSize = Number(pressure?.contextWindow)
            if (Number.isFinite(tokens) && Number.isFinite(windowSize) && tokens >= 0 && windowSize > 0) {
                pressureTokens = tokens
                contextWindow = windowSize
                percent = (tokens / windowSize) * 100
            }
        }
        catch (error) { log('handover: 读取上下文占用失败', describe(error)) }

        let sizeBytes = null
        let sizeMb = null
        // 请求体大小取本回合真正出站 fetch 的峰值字节数（按 UTF-8 body 字节计），
        // 不是 session.v4.jsonl 之类会话文件的大小。requestMeter 没抓到请求时 peakBytes 返回 null，
        // 这里不会拿 0 冒充「很小」，避免把「没测到」误判成「没超过」或「超过」。
        try {
            const peak = this.requestMeter?.peakBytes?.(entry.sessionId)
            const bytes = peak === null || peak === undefined ? NaN : Number(peak)
            if (Number.isFinite(bytes) && bytes >= 0) {
                sizeBytes = bytes
                sizeMb = bytes / MB
            }
        }
        catch (error) { log('handover: 读取模型请求体大小失败', describe(error)) }

        const reasons = []
        // 两个指标都是严格大于阈值才触发（等于阈值不算），与「超过 70% / 超过 7 MiB」的约定一致。
        // 只要任一项有效且超过阈值就触发；读取失败的那一项保持 null，不单独触发，避免误换窗口。
        if (percent !== null && percent > contextLimit) {
            reasons.push(`上下文已占用 ${percent.toFixed(1)}%（超过 ${contextLimit}%）`)
        }
        if (sizeMb !== null && sizeMb > packageLimit) {
            reasons.push(`模型请求体约 ${sizeMb.toFixed(2)} MB（超过 ${packageLimit} MB）`)
        }
        return {
            exceeded: reasons.length > 0,
            percent,
            pressureTokens,
            contextWindow,
            requestBytes: sizeBytes,
            requestMb: sizeMb,
            sizeBytes,
            sizeMb,
            limits: { contextPercent: contextLimit, packageMb: packageLimit },
            reasons,
        }
    }

    collectHandover(ref, state) {
        // 正文来源优先级：qq_handover 工具（首选，直接内存交接）→ 工作区 handover.md（工具不可用时的退路）
        // → 固定兜底文案（仍有 notes.md 可读，保证新窗口至少知道去读笔记）。
        // 只接受 mtime 不早于开始时间前 2 秒的 handover.md，避免误把上一次遗留的旧交接当成这次内容。
        let text = String(state.handoverText ?? '').trim()
        let source = text !== '' ? 'tool' : 'none'
        if (text === '') {
            const knobs = this.getKnobs(ref) ?? {}
            const cwd = chatDir(knobs.workspaceRoot, ref, knobs.persona)
            const file = path.join(cwd, 'handover.md')
            try {
                const stat = statSync(file)
                if (stat.isFile() && stat.mtimeMs >= state.startedAt - 2000) {
                    const fromFile = readFileSync(file, 'utf8').trim()
                    if (fromFile !== '') {
                        text = fromFile
                        source = 'file'
                    }
                }
            }
            catch { /* 没有固定文件就走兜底 */ }
        }
        if (text === '') {
            text = '上一个窗口没有留下交接正文。请先读取当前工作区的 notes.md（长期笔记）了解情况，再继续处理。'
            source = 'fallback'
        }
        return { text, source }
    }

    async archiveOld(entry) {
        const registry = this.ctx.workspaceRegistry
        if (typeof registry?.archiveSession !== 'function') {
            throw new Error('宿主没有 workspaceRegistry.archiveSession，无法归档旧窗口')
        }
        // 旧窗口不是删除而是归档：会话记录仍保留供追溯，但不再作为当前聊天窗口使用。
        // stopActivity 让宿主先停掉旧会话可能残留的活动，再建新窗口，避免两边同时跑同一聊天。
        await registry.archiveSession(entry.sessionId, { stopActivity: true })
        this.archivedSessions.add(entry.sessionId)
        log('handover: 旧窗口已归档', entry.sessionId)
    }

    async deliverReply(ref, reply) {
        if (typeof this.deliver !== 'function') return
        if (isSilentReply(reply)) return
        try { await this.deliver(ref, reply) }
        catch (error) { log('handover: 新窗口回复发送失败', describe(error)) }
    }

    /**
     * 在 bridge 的同聊天串行队列里执行；内部只用 bridge.runTurn，不再入队，避免自己等自己。
     *
     * 顺序不能乱：必须先让旧窗口完成最后的笔记+交接整理，再归档旧窗口；
     * 归档后清掉 bridge.chats 里缓存的旧 entry，ensure 才会在同一工作区建出新会话 ID；
     * 新窗口第一条消息必须带交接正文（否则新窗口没有旧上下文可依赖），
     * 在整理期间以及新窗口处理首条消息期间攒下的用户消息，逐批交给新窗口，直到 pending 为空。
     */
    async runHandover(ref, state) {
        const bridge = this.bridge
        const knobs = this.getKnobs(ref) ?? {}
        let oldEntry = null
        try {
            oldEntry = await bridge.ensure(ref)
            log('handover: 旧窗口开始整理笔记与交接', oldEntry.sessionId)
            const oldPrompt = buildHandoverPrompt(state.metrics, { ref, now: Date.now(), promptInjection: knobs.promptInjection })
            const oldReply = await bridge.runTurn(oldEntry, oldPrompt, [])
            log('handover: 旧窗口整理回合结束', oldEntry.sessionId, `${oldReply.length} 字`)
            const collected = this.collectHandover(ref, state)
            state.acceptTool = false
            log('handover: 交接正文来源', collected.source, `${collected.text.length} 字`)

            await this.archiveOld(oldEntry)
            bridge.chats.delete(bridge.key(ref))
            const newEntry = await bridge.ensure(ref)
            if (newEntry.sessionId === oldEntry.sessionId) {
                throw new Error(`新窗口没有换会话：${newEntry.sessionId}`)
            }
            log('handover: 新窗口已建立', newEntry.sessionId)

            let first = true
            for (;;) {
                const pending = state.pending.splice(0, state.pending.length)
                if (!first && pending.length === 0) break
                const prompt = buildHandoverStartPrompt({ handover: first ? collected.text : '', source: collected.source, pending, ref, now: Date.now(), promptInjection: knobs.promptInjection })
                const parts = pending.flatMap(item => Array.isArray(item.imageParts) ? item.imageParts : [])
                const reply = await bridge.runTurn(newEntry, prompt, parts)
                await this.deliverReply(ref, reply)
                first = false
                if (state.pending.length === 0) break
            }
            log('handover: 完成', oldEntry.sessionId, '->', newEntry.sessionId)
        }
        catch (error) {
            log('handover: 交接失败', describe(error))
            // 交接任何一步失败都不能丢用户消息：把期间攒下的 pending 交给当前可用的窗口
            // （没切成就是旧窗口，切成了就是新窗口），先清掉 phase 让 drainPending 能正常取会话。
            state.phase = 'idle'
            state.acceptTool = false
            await this.drainPending(ref, state)
        }
        finally {
            state.phase = 'idle'
            state.acceptTool = false
            state.handoverText = ''
            state.metrics = null
            state.sessionId = ''
        }
    }

    async drainPending(ref, state) {
        if (state.pending.length === 0) return
        let entry = null
        try { entry = await this.bridge.ensure(ref) }
        catch (error) { log('handover: 兜底取会话失败', describe(error)); return }
        while (state.pending.length > 0) {
            const pending = state.pending.splice(0, state.pending.length)
            try {
                const prompt = pending.map(item => item.text).join('\n')
                const parts = pending.flatMap(item => Array.isArray(item.imageParts) ? item.imageParts : [])
                const reply = await this.bridge.runTurn(entry, prompt, parts)
                await this.deliverReply(ref, reply)
            }
            catch (error) { log('handover: 兜底处理用户消息失败', describe(error)) }
        }
    }

    dispose() {
        // 插件热重载/卸载时清空尚未交接的状态；此时不再发起新的交接任务。
        this.disposed = true
        this.states.clear()
    }
}

function positiveNumber(value, fallback) {
    const number = Number(value)
    return Number.isFinite(number) && number > 0 ? number : fallback
}
