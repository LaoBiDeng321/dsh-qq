import path from 'node:path'
import { readFileSync, statSync } from 'node:fs'
import { describe, log } from '../log.mjs'
import { isSilentReply } from '../wake/random-wake.mjs'
import { chatDir } from './persona.mjs'

const MB = 1024 * 1024

/** 旧窗口的整理提醒：这是插件触发的内部回合，回复不发给用户。 */
export function buildHandoverPrompt(metrics) {
    const lines = [
        '【自动交接 · 内部提醒】',
        `当前窗口${metrics.reasons.join('，')}，继续使用可能会出问题，需要切换到新窗口。`,
        '请在结束本轮前做最后一次整理（本轮是内部交接，你的回复不会发给用户）：',
        '1. 整理并更新当前工作区的 notes.md：保留重要事实、约定、待办和未完成事项。',
        '2. 核对给下一个会话窗口的交接内容：目标、关键背景、已完成、未完成、注意事项、下一步，确保新窗口没有旧上下文也能接手。',
        '3. 调用 qq_handover 工具提交交接正文（content）。如果工具不可用，就把交接正文写入工作区的 handover.md。',
        '提交后正常结束本轮即可；插件会在本轮结束后归档这个窗口，并自动开启新窗口，把交接正文和交接期间用户发来的消息一起作为初始提示词发给它。',
    ]
    return lines.join('\n')
}

/** 新窗口的初始提示词：交接正文 + 交接期间累积的用户消息。 */
export function buildHandoverStartPrompt({ handover, source = 'tool', pending = [] }) {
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
    return lines.join('\n')
}

/**
 * 自动交接：一轮正常回复结束后检查上下文占用与模型请求体大小，
 * 任一超过阈值就在同一聊天队列里让旧窗口整理笔记、提交交接，
 * 归档旧窗口，再开新窗口把交接与期间累积的用户消息作为初始提示词发过去。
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
        state.pending.push({ text: content, imageParts: parts, at })
        log('handover: 交接期间收到用户消息，先攒着', this.bridge.key(ref), `${content.length} 字`)
    }

    /** 旧窗口的模型在整理回合里调用 qq_handover 提交交接正文。 */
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
     */
    async afterTurn(ref, entry) {
        if (this.disposed) return false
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
        const contextLimit = positiveNumber(cfg.contextPercent, 70)
        const packageLimit = positiveNumber(cfg.packageMb, 7)

        let pressureTokens = null
        let contextWindow = null
        let percent = null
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

    /** 在 bridge 的同聊天串行队列里执行；内部只用 bridge.runTurn，不再入队，避免自己等自己。 */
    async runHandover(ref, state) {
        const bridge = this.bridge
        const knobs = this.getKnobs(ref) ?? {}
        let oldEntry = null
        try {
            oldEntry = await bridge.ensure(ref)
            log('handover: 旧窗口开始整理笔记与交接', oldEntry.sessionId)
            const oldPrompt = buildHandoverPrompt(state.metrics)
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
                const prompt = buildHandoverStartPrompt({ handover: first ? collected.text : '', source: collected.source, pending })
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
            // 把期间攒下的用户消息交给当前可用的窗口（没切成就是旧窗口，切成了就是新窗口），别丢消息。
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
        this.disposed = true
        this.states.clear()
    }
}

function positiveNumber(value, fallback) {
    const number = Number(value)
    return Number.isFinite(number) && number > 0 ? number : fallback
}
