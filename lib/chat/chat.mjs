import path from 'node:path'
import { describe, log } from '../log.mjs'
import { chatDir, ensurePersona } from './persona.mjs'
import { OUTBOUND_KEY, admitImageForModel, makeUserMessage, messageText } from './chat_helpers.mjs'
import { installStickerTools } from './chat_sticker_tools.mjs'
import { installSendFileTool, installRecallTool, installPokeTool, installScheduleTool, installPersonaSection, installHandoverTool } from './chat_extra_tools.mjs'
import { role_of, preset_for, permission_for, ROLE_ADMIN } from './roles.mjs'

export { OUTBOUND_KEY } from './chat_helpers.mjs'

/** 每个 QQ 聊天 ↔ 宿主里的一条原生会话（会话归宿主所有，所以能出现在侧边栏、不重复）。 */
export class ChatBridge {
    constructor(ctx, getKnobs, options = {}) {
        this.ctx = ctx
        this.getKnobs = getKnobs
        this.stickers = options.stickers ?? null
        this.embed = options.embed ?? null
        this.embedChain = Promise.resolve()
        this.sendImage = options.sendImage ?? null
        this.sendFile = options.sendFile ?? null
        this.recall = options.recall ?? null
        this.poke = options.poke ?? null
        // 群最近发言人的 QQ 号（index.js 维护），poke 工具默认目标。
        this.lastSender = options.lastSender ?? null
        this.scheduler = options.scheduler ?? null
        this.handover = options.handover ?? null
        this.requestMeter = options.requestMeter ?? null
        this.agents = ctx.agents
        this.registry = ctx.workspaceRegistry
        this.chats = new Map()
        // 每条 agent scope 装过哪些能力（guard/表情工具/人设段），避免重复注册被宿主拒绝。
        this.composed = new WeakMap()
        this.capture = new Map()
        this.chains = new Map()
        // 本轮「已给模型看过的图」（按聊天分开、每轮清空）：看过的图不再重复塞附件。
        this.seenImages = new Map()
        ctx.on('session/event', (session, event) => this.onSessionEvent(session, event))
    }

    /** 当前配置下这个聊天房间的角色：管理员私聊是 admin，其余（访客私聊、所有群）一律 guest。 */
    role(ref) { return role_of(this.getKnobs(ref), ref) }

    /** 同一个 QQ 在管理员/访客之间切换时，缓存、队列、交接状态互不串用。 */
    key(ref) { return `${this.role(ref)}:${ref.type}:${ref.id}` }

    /**
     * 现取「当前这茬」的出站函数（sendImage / sendFile / recall / poke / lastSender / scheduler）。
     * 没发布过（测试直接 new ChatBridge 时）退回构造时传入的这份。
     */
    outbound(name) {
        const box = globalThis[OUTBOUND_KEY]
        if (box !== null && box !== undefined && typeof box[name] === 'function') return box[name]
        const own = this[name]
        return typeof own === 'function' ? own : null
    }

    sessionId(ref) {
        const persona = this.getKnobs(ref)?.persona ?? 'default'
        // 管理员私聊沿用原会话 id（历史不断，旧会话记录里的 qq-chat 预设现在解析为管理员预设）；
        // 访客私聊与所有群聊走独立的 guest 命名空间，避免复用旧的高权限会话或旧预设组合。
        if (this.role(ref) === ROLE_ADMIN) return `qq-${persona}-${ref.type}-${ref.id}`
        return `qq-${persona}-guest-${ref.type}-${ref.id}`
    }

    /**
     * 归档过的会话会被宿主的 archived-session-gate 拦成 blocked（连模型都不叫），
     * 所以遇到归档就换一个后缀继续用，跟社区插件的做法一致。
     */
    usableSessionId(ref) {
        const base = this.sessionId(ref)
        const archived = this.registry?.archivedSessionIds
        if (!Array.isArray(archived) || archived.length === 0) return base
        const taken = new Set(archived.map(id => String(id)))
        if (!taken.has(base)) return base
        for (let n = 2; n < 100; n += 1) {
            const next = `${base}-r${n}`
            if (!taken.has(next)) {
                log('chat: 会话已归档，改用', next)
                return next
            }
        }
        return `${base}-r${Date.now()}`
    }

    title(ref) {
        const who = ref.name === undefined || ref.name === '' ? String(ref.id) : `${ref.name}（${ref.id}）`
        return ref.type === 'group' ? `群 ${who}` : `私聊 ${who}`
    }

    async ensure(ref) {
        const key = this.key(ref)
        const knobs = this.getKnobs(ref)
        const cwd = chatDir(knobs.workspaceRoot, ref, knobs.persona)
        // 每回合都刷一遍人设区：文本没变就不写盘，改了人设下一轮就生效。
        ensurePersona(cwd, knobs)

        const cached = this.chats.get(key)
        if (cached !== undefined) {
            const current = this.agents.get?.(cached.sessionId)
            if (current !== undefined) {
                // 宿主可能把同一条会话重建成新的 agent 实例（重启、归档恢复、面板里重开），
                // 旧 entry 里的 agent 就是死的，能力也不在新实例上。
                if (current !== cached.agent) {
                    log('chat: 会话被重建，补装能力', cached.sessionId)
                    await this.composeLive(current, ref)
                    cached.agent = current
                }
                return cached
            }
            this.chats.delete(key)
        }

        const sessionId = this.usableSessionId(ref)

        let workspace
        try {
            workspace = await this.registry.resolveByPath?.(cwd)
            if (workspace === undefined) workspace = await this.registry.create(cwd, this.title(ref))
        }
        catch (error) { log('workspace: 解析/创建工作区失败', describe(error)) }

        const live = this.agents.get?.(sessionId)
        if (live !== undefined) {
            log('chat: 复用活着的会话', sessionId)
            // 关键：宿主的桌面端可能先把这条会话 resume 起来了（比如 QQ 会话正好
            // 是界面上打开的当前会话），那条 agent 是宿主自己建的，没走过我们的
            // setup，所以表情工具、人设段、工具箱拦截全都不在。这里补一遍。
            await this.composeLive(live, ref)
            const entry = { ref, sessionId, agent: live, workspace }
            this.chats.set(key, entry)
            return entry
        }

        const agentOptions = {}
        try {
            const selection = this.ctx.agentDefaultModel?.currentSelection?.()
            log('model: 默认选择', JSON.stringify(selection ?? null))
            if (selection !== undefined && selection !== null) {
                agentOptions.provider = selection.provider
                agentOptions.model = selection.model
                if (selection.reasoningEffort !== undefined) agentOptions.reasoningEffort = selection.reasoningEffort
            }
        }
        catch (error) { log('model: 取默认模型失败', describe(error)) }

        const setup = async agentCtx => {
            await this.composeAgent(agentCtx, ref, { mountPreset: true })
        }

        let handle
        let persisted = false
        try {
            const stat = await this.ctx.sessionPersistence?.stat?.(sessionId)
            persisted = stat !== undefined && stat !== null
        }
        catch { persisted = false }

        try {
            handle = persisted
                ? await this.agents.resume({ resumeSessionId: sessionId, agentOptions, setup })
                : await this.agents.create({ sessionId, meta: { cwd }, agentOptions, setup })
        }
        catch (error) {
            log(`chat: ${persisted ? 'resume' : 'create'} 失败，换另一种`, describe(error))
            handle = persisted
                ? await this.agents.create({ sessionId, meta: { cwd }, agentOptions, setup })
                : await this.agents.resume({ resumeSessionId: sessionId, agentOptions, setup })
        }

        try { await handle.agent.whenIdle() }
        catch (error) { log('chat: whenIdle 失败', describe(error)) }
        try { this.ctx.approval?.setPolicy?.(handle.agent, 'never') }
        catch (error) { log('chat: approval 策略设置失败', describe(error)) }
        this.apply_permission(handle.agent, ref)
        try { await workspace?.attachSession?.(sessionId) }
        catch (error) { log('chat: attachSession 失败', describe(error)) }
        try { this.ctx.sessionTitle?.rename?.(handle.agent.session, this.title(ref)) }
        catch (error) { log('chat: 标题设置失败', describe(error)) }

        const entry = { ref, sessionId, agent: handle.agent, workspace }
        this.chats.set(key, entry)
        log('chat: 会话就绪', sessionId, '->', cwd)
        return entry
    }

    /**
     * 给一条 agent scope 装上 QQ 那一套：preset、工具箱拦截、表情工具、人设段。
     * setup 回调（新建/恢复）和「复用宿主已经开好的会话」两条路都走这里，
     * 保证哪条道上来的会话都有同样的能力。
     */
    async composeAgent(agentCtx, ref, options = {}) {
        const role = this.role(ref)
        const admin = role === ROLE_ADMIN
        // 同一条 agent scope 只装一次：宿主对重名 tools/section 是直接抛错的，
        // 而 ensure() 每回合都会走到这里。
        let state = this.composed.get(agentCtx)
        if (state === undefined) {
            state = { guard: false, stickers: false, sendFile: false, recall: false, poke: false, schedule: false, persona: false, handover: false }
            this.composed.set(agentCtx, state)
        }
        if (options.mountPreset === true) {
            try {
                if (this.ctx.agentPresets?.mount !== undefined) {
                    // 按角色挂预设：管理员挂 qq-chat（接近桌面标准能力），访客挂 qq-chat-guest
                    // （只有文字聊天、收藏表情发送、撤回、戳一戳、联网与压缩）。访客预设挂不上时
                    // 绝不退回宿主默认预设，直接报错让本轮失败，避免把本机工具暴露给访客。
                    const preset = preset_for(role)
                    let mounted = null
                    try { mounted = await this.ctx.agentPresets.mount(agentCtx, preset) }
                    catch (error) {
                        log(`preset: ${preset} 挂不上`, describe(error))
                        if (!admin) throw error
                    }
                    if (mounted === null) {
                        if (!admin) throw new Error(`访客预设 ${preset} 没有挂载成功`)
                        mounted = await this.ctx.agentPresets.mount(agentCtx, undefined)
                    }
                    log('preset: 已挂载', JSON.stringify({ id: mounted?.id ?? null, name: mounted?.name ?? null }))
                }
                else log('preset: 宿主没有 agentPresets 服务')
            }
            catch (error) {
                log('preset: 挂载失败', describe(error))
                // 访客预设挂不上时必须让本轮失败，绝不能带着宿主默认预设（可能含本机工具）继续跑。
                if (!admin) throw error
            }
        }
        if (!state.guard) {
            state.guard = true
            try {
                // QQ 聊天里这些工具只会让模型去「找发送方式」或跳确认框，直接挡掉并说明原因。
                const blocked = {
                    ask_user_question: 'QQ 渠道没有人能点确认框：不要用 ask_user_question，按最合理的默认继续，或把问题写进回复里。',
                    plugin_manager: '这是 QQ 聊天，不是配置开发机：不要改插件/配置，直接聊天就行，你的回复文本会自动发出去。',
                    exit_plan_mode: 'QQ 聊天里没有计划模式，直接回话。',
                }
                agentCtx.tools?.guard?.(exec => (blocked[exec.name] ?? undefined))
            }
            catch (error) { log('tools: guard 安装失败', describe(error)) }
        }
        if (!state.stickers) {
            state.stickers = true
            try { this.installStickerTools(agentCtx, ref, role) }
            catch (error) { log('tools: 表情工具安装失败', describe(error)) }
        }
        if (admin && !state.sendFile) {
            state.sendFile = true
            try { this.installSendFileTool(agentCtx, ref) }
            catch (error) { log('tools: 发文件工具安装失败', describe(error)) }
        }
        if (!state.recall) {
            state.recall = true
            try { this.installRecallTool(agentCtx, ref) }
            catch (error) { log('tools: 撤回工具安装失败', describe(error)) }
        }
        if (!state.poke) {
            state.poke = true
            try { this.installPokeTool(agentCtx, ref) }
            catch (error) { log('tools: 戳一戳工具安装失败', describe(error)) }
        }
        if (admin && !state.schedule) {
            state.schedule = true
            try { this.installScheduleTool(agentCtx, ref) }
            catch (error) { log('tools: 定时唤醒工具安装失败', describe(error)) }
        }
        if (!state.persona) {
            state.persona = true
            try { this.installPersonaSection(agentCtx, ref) }
            catch (error) { log('prompt: 人设注入失败', describe(error)) }
        }
        if (admin && !state.handover) {
            state.handover = true
            try { this.installHandoverTool(agentCtx, ref) }
            catch (error) { log('tools: 交接工具安装失败', describe(error)) }
        }
    }

    /**
     * 宿主自己 resume 出来的 agent（比如桌面端正开着这条会话）没走过我们的 setup，
     * 表情工具/人设段自然一样都没有。这里就地补上：agent.ctx 就是它自己的 scope。
     */
    async composeLive(live, ref) {
        try { this.ctx.approval?.setPolicy?.(live, 'never') }
        catch (error) { log('chat: approval 策略设置失败', describe(error)) }
        this.apply_permission(live, ref)
        const agentCtx = live?.ctx
        if (agentCtx === undefined || agentCtx === null) {
            log('chat: 活着的会话没有 agent.ctx，能力补不上')
            return
        }
        // 不重挂 preset：这条 agent 是宿主建的，preset 已经由那边挂过。
        log('chat: 补装能力', live?.id ?? '?')
        await this.composeAgent(agentCtx, ref, { mountPreset: false })
    }

    /**
     * 表情库工具：找图、发图、给图打标签。注册在「这个聊天自己的」scope 里，
     * 所以模型一开始就知道自己有发图能力，不用去翻文件找发送方式。
     */

    /** 只补「还没有向量」的图：已算过的永不重算；一次一个子进程。 */
    backfillVectors(limit = 200) {
        if (typeof this.embed !== 'function') return Promise.resolve(0)
        const missing = this.stickers.missingVectors(limit)
        if (missing.length === 0) return Promise.resolve(0)
        log('sticker: 增量补向量', `${missing.length} 张（已有 ${this.stickers.vectorCount()} 条）`)
        for (const entry of missing) this.scheduleEmbedding(entry)
        return this.embedChain.then(() => missing.length)
    }

    scheduleEmbedding(entry) {
        if (typeof this.embed !== 'function') return
        if (this.stickers.hasVector(entry.fileName)) return
        this.embedChain = this.embedChain
            .then(async () => {
                const started = Date.now()
                const { vector } = await this.embed('image', entry.file)
                this.stickers.saveVector(entry.fileName, vector.toString('base64'))
                log('sticker: vector', `${entry.fileName} ${vector.length} 维 ${((Date.now() - started) / 1000).toFixed(1)}s`)
            })
            .catch(error => log('sticker: vector 失败', describe(error)))
    }

    /**
     * 本轮已看图去重：sticker_random 已经给模型看过的图，send_image 发完不再重复塞附件。
     * 按聊天分开记（不同聊天互不影响），turn() 每轮开始时清空；存图失败不算「看过」。
     */
    admitImage(ctx, exec, ref, file) {
        const key = this.key(ref)
        let seen = this.seenImages.get(key)
        if (seen === undefined) {
            seen = new Set()
            this.seenImages.set(key, seen)
        }
        const norm = path.resolve(file)
        if (seen.has(norm)) return Promise.resolve(null)
        return admitImageForModel(ctx, exec, file).then(attachment => {
            if (attachment !== null) seen.add(norm)
            return attachment
        })
    }

    /** 按角色写权限预设：管理员 danger-full-access，访客 read-only（工具本身另由访客预设裁剪）。 */
    apply_permission(agent, ref) {
        const role = this.role(ref)
        try { this.ctx.permissionPresets?.set?.(agent.session, permission_for(role)) }
        catch (error) { log('chat: 权限预设设置失败', describe(error)) }
        // set('read-only') 会把 approval 改回 ask；QQ 没有审批界面，统一改回 never（需要审批的操作直接拒绝）。
        try { this.ctx.approval?.setPolicy?.(agent, 'never') }
        catch (error) { log('chat: approval 策略设置失败', describe(error)) }
    }

    installStickerTools(agentCtx, ref, role = ROLE_ADMIN) { installStickerTools(this, agentCtx, ref, { guest: role !== ROLE_ADMIN }) }
    installSendFileTool(agentCtx, ref) { installSendFileTool(this, agentCtx, ref) }
    installRecallTool(agentCtx, ref) { installRecallTool(this, agentCtx, ref) }
    installPokeTool(agentCtx, ref) { installPokeTool(this, agentCtx, ref) }
    installScheduleTool(agentCtx, ref) { installScheduleTool(this, agentCtx, ref) }
    installPersonaSection(agentCtx, ref) { installPersonaSection(this, agentCtx, ref) }
    installHandoverTool(agentCtx, ref) { installHandoverTool(this, agentCtx, ref) }

    onSessionEvent(session, event) {
        const pending = this.capture.get(session.id)
        if (pending === undefined) return
        pending.types.push(String(event?.type ?? '?'))
        try {
            if (event.type === 'assistant/message') {
                const message = event.data?.message
                if (message?.role !== 'assistant' || message?.source?.kind !== 'model') return
                if (event.data?.interrupted === true) return
                const text = messageText(message)
                const hasToolCall = Array.isArray(message.content) && message.content.some(part => part?.type === 'tool-call')
                if (text !== '') {
                    if (hasToolCall) pending.narration.push(text)
                    else pending.lines.push(text)
                }
                return
            }
            if (event.type === 'assistant/attempt') {
                pending.errors.push(`attempt: ${describe(event.data?.stream ?? 'no stream')}`)
                return
            }
            if (event.type === 'turn/start') {
                pending.types.push(`turn/start(${JSON.stringify(event.data?.turn ?? null)})`)
                return
            }
            if (event.type === 'turn/end') {
                pending.types.push(`turn/end(${JSON.stringify(event.data?.reason ?? null)})`)
                pending.done = true
                pending.finish()
                return
            }
            const type = String(event.type ?? '')
            if (/error|fail|abort/i.test(type)) pending.errors.push(type)
        }
        catch (error) { log('session/event 处理异常', describe(error)) }
    }

    captureFor(sessionId, timeoutMs = 0) {
        let resolveTurn
        const promise = new Promise((resolve, reject) => {
            resolveTurn = resolve
            const ms = Number(timeoutMs)
            const timer = Number.isFinite(ms) && ms > 0
                ? setTimeout(() => {
                    this.capture.delete(sessionId)
                    reject(new Error('turn timeout'))
                }, ms)
                : null
            const pending = {
                lines: [],
                types: [],
                narration: [],
                errors: [],
                done: false,
                finish: () => {
                    if (timer !== null) clearTimeout(timer)
                    this.capture.delete(sessionId)
                    const text = pending.lines.length > 0 ? pending.lines : pending.narration
                    resolveTurn({ text: text.join('\n').trim(), errors: [...pending.errors], types: [...pending.types] })
                },
            }
            this.capture.set(sessionId, pending)
        })
        return { promise }
    }

    /** 串行化同一聊天的回合，避免同一会话并发 followup。 */
    queue(key, task) {
        const previous = this.chains.get(key) ?? Promise.resolve()
        const next = previous.then(task, task)
        this.chains.set(key, next.catch(() => undefined))
        return next
    }

    /** 真正给指定会话发一轮 followup 并等 turn/end，不再入队。调用方必须已持有该聊天的队列权。 */
    async runTurn(entry, text, extraParts = []) {
        const key = this.key(entry.ref)
        // 新的一轮：清掉上一轮「已给模型看过的图」记录。
        this.seenImages.delete(key)
        // 每个用户回合/内部回合开始时清零本会话的请求体峰值并开始计量。
        // requestMeter 记录的是本回合真正发出的模型请求 body 峰值，回合结束后交给 handover.measure 判断。
        this.requestMeter?.begin?.(entry.sessionId)
        const timeoutMs = this.getKnobs(entry.ref)?.reply?.turnTimeoutMs ?? 0
        const capture = this.captureFor(entry.sessionId, timeoutMs)
        try { this.ctx.approval?.setPolicy?.(entry.agent, 'never') } catch { /* ignore */ }
        log('turn: followup', entry.sessionId, JSON.stringify(text.slice(0, 60)))
        entry.agent.followup(makeUserMessage(text, extraParts))
        const result = await capture.promise
        log('turn: 收到事件', result.types.join(','))
        if (result.errors.length > 0) log('turn: 事件里有错误', result.errors.join(' | '))
        log('turn: 完成', entry.sessionId, `${result.text.length} 字`)
        return result.text
    }

    async turn(ref, text, extraParts = [], options = {}) {
        const key = this.key(ref)
        // 同一聊天的所有回合（普通消息、固定唤醒、自动整理、新窗口接替）都走这个串行队列，
        // 因此自动交接不会和同聊天的普通回合并发跑；排队顺序见 HandoverManager.afterTurn/runHandover。
        return this.queue(key, async () => {
            // 自动交接正在进行时，晚到的用户消息先攒着，等新窗口建立后作为初始提示词发过去。
            if (options.accumulate === true && this.handover?.isActive(ref) === true) {
                this.handover.defer(ref, text, extraParts)
                return ''
            }
            const entry = await this.ensure(ref)
            const reply = await this.runTurn(entry, text, extraParts)
            // 正常/旧窗口回合结束后检查阈值。afterTurn 只负责同步置 phase 并把整理任务排到队列尾部，
            // 所以这里 await 到的仍是本轮正常回复的结果；整理回合会在队列中紧跟其后执行。
            // 自动交接只对管理员私聊开放：访客没有写笔记/交接工具，也避免访客会话被归档重建。
            if (this.role(ref) === ROLE_ADMIN) {
                try { await this.handover?.afterTurn?.(ref, entry, reply) }
                catch (error) { log('handover: 回合后检查失败', describe(error)) }
            }
            return reply
        })
    }

    disposeAll() {
        this.capture.clear()
        this.chats.clear()
        this.seenImages.clear()
    }
}
