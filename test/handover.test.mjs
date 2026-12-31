import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { HandoverManager, buildHandoverPrompt, buildHandoverStartPrompt } from '../lib/chat/handover.mjs'
import { ChatBridge } from '../lib/chat/chat.mjs'
import { applyWorkspaceOverrides, loadKnobs } from '../lib/config/knobs.mjs'
import { normalize_config, save_config, validate_values } from '../lib/config/config.mjs'

const MB = 1024 * 1024
const ref = { type: 'private', id: '1', name: '测试' }
const baseSession = 'qq-fish-private-1'

function tempDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-qq-handover-')) }
function cleanup(dir) { try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ } }

class FakeBridge {
    constructor(options = {}) {
        this.chains = new Map()
        this.chats = new Map()
        this.calls = []
        this.handover = null
        this.last = Promise.resolve()
        this.options = options
        this.firstSession = baseSession
    }
    key(r) { return `${r.type}:${r.id}` }
    queue(key, task) {
        const previous = this.chains.get(key) ?? Promise.resolve()
        const next = previous.then(task, task)
        this.chains.set(key, next.catch(() => undefined))
        this.last = next
        return next
    }
    async ensure(r) {
        const archived = this.options.isArchived?.(baseSession) === true
        const sessionId = archived ? `${baseSession}-r2` : baseSession
        return { ref: r, sessionId, agent: { session: { id: sessionId } }, workspace: null }
    }
    async runTurn(entry, text, extraParts = []) {
        this.calls.push({ sessionId: entry.sessionId, text, extraParts })
        if (text.includes('【自动交接')) {
            if (this.options.skipTool !== true && this.handover !== null) {
                this.handover.submitHandover(entry.ref, this.options.handoverText ?? 'HANDOVER-CONTENT')
            }
            if (typeof this.options.onOldHandover === 'function') await this.options.onOldHandover(entry)
            return this.options.oldReply ?? '整理完成'
        }
        if (this.options.onUserTurn) this.options.onUserTurn(entry, text)
        if (entry.sessionId === this.firstSession) return this.options.oldUserReply ?? '旧窗口正常回复'
        return this.options.newReply ?? '新窗口处理完成'
    }
}

function setup(options = {}) {
    const dir = tempDir()
    const knobs = {
        persona: 'fish',
        workspaceRoot: dir,
        handover: { enabled: true, contextPercent: 70, packageMb: 7 },
        reply: { turnTimeoutMs: 0 },
        ...options.knobs,
    }
    const state = {
        percent: options.percent ?? 75,
        tokens: options.tokens ?? 750,
        windowSize: options.windowSize ?? 1000,
        requestBytes: options.requestBytes ?? MB,
        archiveError: options.archiveError ?? null,
    }
    const archived = new Set()
    const delivered = []
    const bridge = new FakeBridge({
        ...options,
        isArchived: id => archived.has(id),
    })
    const ctx = {
        get(name) {
            if (name === 'tokenMeter') {
                return {
                    contextPressure() {
                        if (state.tokens === null) return {}
                        return { pressureTokens: state.tokens, contextWindow: state.windowSize }
                    },
                }
            }
            return null
        },
        workspaceRegistry: {
            archivedSessionIds: [],
            async archiveSession(id) {
                if (state.archiveError !== null) throw new Error(state.archiveError)
                archived.add(id)
            },
        },
    }
    const manager = new HandoverManager({
        ctx,
        bridge,
        getKnobs: () => knobs,
        deliver: async (r, text) => { delivered.push({ ref: r, text }) },
        requestMeter: { peakBytes: () => state.requestBytes },
    })
    bridge.handover = manager
    return { dir, knobs, bridge, manager, ctx, delivered, archived, state }
}

test('提示词包含阈值原因、笔记整理、交接工具与新窗口消息要求', () => {
    const oldPrompt = buildHandoverPrompt({
        reasons: ['上下文已占用 72.5%（超过 70%）', '模型请求体约 8.50 MB（超过 7 MB）'],
    })
    assert.match(oldPrompt, /72\.5%/)
    assert.match(oldPrompt, /请求体约 8\.50 MB/)
    assert.match(oldPrompt, /notes\.md/)
    assert.match(oldPrompt, /qq_handover/)
    assert.match(oldPrompt, /handover\.md/)
    assert.match(oldPrompt, /不会发给用户/)

    const withMessages = buildHandoverStartPrompt({
        handover: '交接正文',
        pending: [{ text: '用户消息 A', imageParts: [{ type: 'image' }] }, { text: '用户消息 B', imageParts: [] }],
    })
    assert.match(withMessages, /--- 交接内容 ---/)
    assert.match(withMessages, /交接正文/)
    assert.match(withMessages, /交接期间用户发来的消息/)
    assert.match(withMessages, /用户消息 A/)
    assert.match(withMessages, /附带 1 张图片/)
    assert.match(withMessages, /用户消息 B/)
    assert.match(withMessages, /会自动发到 QQ/)
    assert.doesNotMatch(withMessages, /\[SILENT\]/)

    const silentWake = buildHandoverStartPrompt({ handover: '交接正文', pending: [] })
    assert.match(silentWake, /\[SILENT\]/)
    assert.doesNotMatch(silentWake, /交接期间用户发来的消息/)
})

test('handover 配置有默认值，可保存并被工作区覆盖', () => {
    const dir = tempDir()
    try {
        const defaults = loadKnobs(dir)
        assert.deepEqual(defaults.handover, { enabled: true, contextPercent: 70, packageMb: 7 })
        const normalized = normalize_config(dir, { handover: { contextPercent: 60, packageMb: 5 } })
        assert.deepEqual(normalized.values.handover, { enabled: true, contextPercent: 60, packageMb: 5 })
        const saved = save_config(dir, {
            onebot: { url: 'ws://127.0.0.1:3001/', botUin: '10002' },
            access: { owners: [], groups: [], triggerNames: [] },
            quietHours: { enabled: true, start: '00:00', end: '06:30' },
            reply: { chunkChars: 1200, maxBubbles: 5, plainMarkdown: true, turnTimeoutMs: 0 },
            render: { theme: 'light', width: 820, maxPageHeight: 1100, fontSize: 24, paginate: true, paginateMode: 'strict' },
            wake: { groupAwakeMs: 120000, groupTriggerMs: 60000, privateGapMs: 15000, inputStatusTtlMs: 10000, stickerHintAfter: 5, cooldownMs: 30000, logDedupeMs: 30000, on: [], log: [], sleep: { enabled: true, bedBeforeMinutes: 5, wakeAfterMinutes: 1 } },
            randomWake: { enabled: true, private: true, group: false, meanMinutes: 300, minMinutes: 120, maxMinutes: 480, dailyMax: 2, tickSeconds: 60 },
            handover: { enabled: false, contextPercent: 55, packageMb: 4 },
            persona: 'fish',
            workspaceRoot: dir,
            personasRoot: dir,
            stickers: { dir },
            caption: { enabled: false, batch: 60, gapMs: 250 },
        }, { DSH_HOME: dir })
        assert.equal(saved.saved, true)
        assert.deepEqual(saved.values.handover, { enabled: false, contextPercent: 55, packageMb: 4 })
        const merged = applyWorkspaceOverrides(defaults, { handover: { packageMb: 3 } })
        assert.deepEqual(merged.handover, { enabled: true, contextPercent: 70, packageMb: 3 })
        assert.equal(defaults.handover.packageMb, 7)
        assert.throws(() => validate_values({ ...saved.values, handover: { enabled: true, contextPercent: 0, packageMb: 7 } }), /上下文交接阈值/)
    }
    finally { cleanup(dir) }
})

test('任一阈值超过时触发交接：旧窗口整理→归档→新窗口收到交接与期间用户消息', async () => {
    const s = setup({
        tokens: 750,
        windowSize: 1000,
        requestBytes: MB,
        onOldHandover() {
            // 模拟交接期间用户发来的消息被攒住
            s.manager.defer(ref, 'HANDOVER-USER-MSG', [])
        },
    })
    try {
        const triggered = await s.manager.afterTurn(ref, { sessionId: baseSession, agent: { session: { id: baseSession } } })
        assert.equal(triggered, true)
        await s.bridge.last

        assert.deepEqual([...s.archived], [baseSession])
        assert.equal(s.bridge.calls.length, 2)
        assert.equal(s.bridge.calls[0].sessionId, baseSession)
        assert.match(s.bridge.calls[0].text, /上下文已占用 75\.0%/)
        assert.doesNotMatch(s.bridge.calls[0].text, /请求体/)
        assert.equal(s.bridge.calls[1].sessionId, `${baseSession}-r2`)
        assert.match(s.bridge.calls[1].text, /HANDOVER-CONTENT/)
        assert.match(s.bridge.calls[1].text, /HANDOVER-USER-MSG/)
        assert.equal(s.delivered.length, 1)
        assert.equal(s.delivered[0].text, '新窗口处理完成')
        assert.equal(s.manager.isActive(ref), false)
        assert.equal(s.manager.submitHandover(ref, 'late').ok, false)
    }
    finally { cleanup(s.dir) }
})

test('只看请求体也触发，阈值都未超过不触发，关闭后不触发', async () => {
    const bySize = setup({ tokens: 500, windowSize: 1000, requestBytes: 8 * MB })
    try {
        assert.equal(await bySize.manager.afterTurn(ref, { sessionId: baseSession, agent: { session: {} } }), true)
        await bySize.bridge.last
        assert.match(bySize.bridge.calls[0].text, /8\.00 MB/)
        assert.doesNotMatch(bySize.bridge.calls[0].text, /上下文已占用/)
    }
    finally { cleanup(bySize.dir) }

    const below = setup({ tokens: 700, windowSize: 1000, requestBytes: 7 * MB })
    try {
        assert.equal(await below.manager.afterTurn(ref, { sessionId: baseSession, agent: { session: {} } }), false)
        assert.equal(below.bridge.calls.length, 0)
    }
    finally { cleanup(below.dir) }

    const disabled = setup({ tokens: 900, windowSize: 1000, requestBytes: 20 * MB, knobs: { handover: { enabled: false, contextPercent: 70, packageMb: 7 } } })
    try {
        assert.equal(await disabled.manager.afterTurn(ref, { sessionId: baseSession, agent: { session: {} } }), false)
        assert.equal(disabled.bridge.calls.length, 0)
    }
    finally { cleanup(disabled.dir) }
})

test('工具不可用时用工作区固定文件 handover.md 兜底', async () => {
    let fileText = ''
    const s = setup({
        skipTool: true,
        oldReply: '',
        onOldHandover() {
            const dir = path.join(s.dir, 'fish', 'private-1')
            fs.mkdirSync(dir, { recursive: true })
            const file = path.join(dir, 'handover.md')
            fileText = 'FILE-HANDOVER-CONTENT'
            fs.writeFileSync(file, fileText, 'utf8')
        },
    })
    try {
        assert.equal(await s.manager.afterTurn(ref, { sessionId: baseSession, agent: { session: {} } }), true)
        await s.bridge.last
        assert.equal(fileText, 'FILE-HANDOVER-CONTENT')
        assert.match(s.bridge.calls[1].text, /FILE-HANDOVER-CONTENT/)
    }
    finally { cleanup(s.dir) }
})

test('旧窗口工具调用与 qq_handover 注册：只在交接整理回合接收', async () => {
    const s = setup({ skipTool: true })
    try {
        const registered = []
        const agentCtx = { tools: { register: tool => registered.push(tool) } }
        ChatBridge.prototype.installHandoverTool.call(s.bridge, agentCtx, ref)
        assert.equal(registered.length, 1)
        const tool = registered[0]
        assert.equal(tool.name, 'qq_handover')

        const early = await tool.execute({ content: '太早提交' })
        assert.equal(early.ok, false)

        const state = s.manager.stateFor(ref)
        state.phase = 'writing'
        state.acceptTool = true
        state.sessionId = baseSession
        const ok = await tool.execute({ content: '工具提交的交接' })
        assert.equal(ok.ok, true)
        assert.equal(state.handoverText, '工具提交的交接')
        assert.equal((await tool.execute({ content: '   ' })).ok, false)
    }
    finally { cleanup(s.dir) }
})

test('归档失败时不丢消息：期间用户消息交给当前窗口处理', async () => {
    const s = setup({
        archiveError: 'archive refused',
        onOldHandover() {
            s.manager.defer(ref, 'FAILURE-USER-MSG', [])
        },
    })
    try {
        assert.equal(await s.manager.afterTurn(ref, { sessionId: baseSession, agent: { session: {} } }), true)
        await s.bridge.last
        // 第一次旧窗口整理，第二次是失败后把攒下的消息交给旧窗口
        assert.equal(s.bridge.calls.length, 2)
        assert.match(s.bridge.calls[1].text, /FAILURE-USER-MSG/)
        assert.equal(s.bridge.calls[1].sessionId, baseSession)
        assert.equal(s.delivered.length, 1)
        assert.equal(s.delivered[0].text, '旧窗口正常回复')
        assert.equal(s.manager.isActive(ref), false)
    }
    finally { cleanup(s.dir) }
})

test('ChatBridge.turn 在自动交接进行中把晚到的用户消息攒起来', async () => {
    const s = setup({ skipTool: true })
    try {
        const bridge = new ChatBridge({ on() {} }, () => s.knobs, { handover: s.manager })
        let seenText = ''
        const agent = {
            session: { id: baseSession },
            followup() {},
        }
        bridge.chats.set(bridge.key(ref), { ref, sessionId: baseSession, agent, workspace: null })
        // 让 ensure 直接返回缓存里的 entry（agents.get 需要返回活着的实例）
        bridge.agents = { get: () => agent }
        s.manager.defer(ref, 'existing', [])
        const state = s.manager.stateFor(ref)
        state.phase = 'writing'
        const reply = await bridge.turn(ref, 'LATE-USER-MSG', [{ type: 'image' }], { accumulate: true })
        assert.equal(reply, '')
        assert.equal(state.pending.length, 2)
        assert.equal(state.pending[1].text, 'LATE-USER-MSG')
        assert.equal(state.pending[1].imageParts.length, 1)
        seenText = state.pending.map(item => item.text).join('|')
        assert.match(seenText, /existing/)
        state.phase = 'idle'
    }
    finally { cleanup(s.dir) }
})
