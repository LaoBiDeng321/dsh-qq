import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { describe, log } from './log.mjs'
import { chatDir, enabledSkills, ensurePersona, personaRoot, renderPersonaText } from './persona.mjs'
import { renderSkills } from './skills.mjs'
import { sniffExt } from './stickers.mjs'

/**
 * 宿主 tools.register() 要的是 defineTool() 产出的形状：parameters 是 JSON Schema，
 * output 至少给 { schema, render }。这里补一层薄封装，省得插件去 import 宿主内部包。
 */
/**
 * 宿主的 output.render 必须返回 ContentBlock[]（[dsh-tools contracts.ts:21]
 * `render(args, value): ContentBlock[]`）。这里各工具的 render 写的是字符串，
 * 字符串一旦当成 content 交给宿主就会在下游 `content.some(...)` 处炸掉，
 * 所以统一在注册口兜成 content 数组。
 */
function toContent(rendered) {
    if (Array.isArray(rendered)) return rendered
    if (rendered === null || rendered === undefined) return []
    return [{ type: 'text', text: typeof rendered === 'string' ? rendered : JSON.stringify(rendered) }]
}

function asTool(spec) {
    const render = spec.output?.render ?? ((args, value) => (typeof value === 'string' ? value : JSON.stringify(value ?? null)))
    const tool = {
        name: spec.name,
        description: spec.description,
        parameters: spec.parameters,
        timeoutMs: spec.timeoutMs,
        output: {
            schema: spec.output?.schema ?? { type: 'object' },
            render: (args, value) => toContent(render(args, value)),
        },
        async execute(args, exec) {
            return spec.execute(args, exec)
        },
    }
    // 工具结果里带图：宿主 dsh-tools 在 result.content 上认 {type:'image', attachment}。
    // 附件必须由 attachments.saveImages() 存出来，此时还不知道图片字节，
    // 所以存图动作放在 execute 里（拿到 exec/attachments 后），这里只把已存好的
    // attachment 从 result 里挑出来交给宿主。
    if (typeof spec.projectContent === 'function') {
        tool.projectContent = (exec, result) => spec.projectContent(exec, result)
    }
    return tool
}

/**
 * 投影门：execute 时把 { value, fallbackContent, content } 记在 exec 上，
 * projectContent 时只有结果仍是那条、内容也没被别人改过，才换上带图的 content。
 * 这是 dsh-mcp-client 的同一套办法——防止把图投到别人的结果上。
 * 用 WeakMap 而不是在 exec 上挂字段，是因为 exec 会被 deepFreeze。
 */
const toolProjections = new WeakMap()
function rememberProjection(exec, value, fallbackContent, imageContent) {
    toolProjections.set(exec, { value, fallbackContent, imageContent })
}
function projectContent(exec, result) {
    const projection = toolProjections.get(exec)
    if (projection === undefined) return undefined
    toolProjections.delete(exec)
    if (result.isError) return undefined
    if (JSON.stringify(result.value) !== JSON.stringify(projection.value)) return undefined
    if (JSON.stringify(result.content) !== JSON.stringify(projection.fallbackContent)) return undefined
    return projection.imageContent
}

// 每轮收尾超时默认关闭（reply.turnTimeoutMs = 0）；>0 时才启用，避免长任务被硬切。

const MEDIA_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' }

/**
 * 把一张本地图存成宿主附件，供工具结果里带图给模型看。
 * 只有当前模型声明了图像输入才存——否则白存一份还占空间。
 * 失败一律降级返回 null，工具照常发送、只是模型看不到画面。
 */
async function admitImageForModel(ctx, exec, file) {
    try {
        const store = ctx.attachments ?? ctx.get?.('attachments')
        if (store === undefined || typeof store.saveImages !== 'function') return null
        const routed = exec.agent?.session?.requestHeader?.()?.config
        const provider = routed?.provider ?? exec.agent?.options?.provider
        const model = routed?.model ?? exec.agent?.options?.model
        const llm = ctx.llm ?? ctx.get?.('llm')
        if (provider !== undefined && model !== undefined && llm !== undefined) {
            const info = await llm.resolveModelInfo(provider, model, exec.signal)
            if (info?.inputModalities !== undefined && !info.inputModalities.includes('image')) return null
        }
        const buffer = fs.readFileSync(file)
        const mediaType = MEDIA_TYPES[sniffExt(buffer)]
        if (mediaType === undefined) return null
        const refs = await store.saveImages([{ data: new Uint8Array(buffer), mediaType, name: path.basename(file) }])
        return refs[0] ?? null
    }
    catch (error) {
        log('tools: 图片附件降级', describe(error))
        return null
    }
}

function makeUserMessage(text, extraParts = []) {
    const parts = [{ type: 'text', text }, ...extraParts]
    return Object.freeze({
        id: randomUUID(),
        role: 'user',
        content: Object.freeze(parts.map(part => Object.freeze(part))),
        source: Object.freeze({ kind: 'plugin:dsh-qq' }),
    })
}

function messageText(message) {
    if (message === null || message === undefined) return ''
    const parts = Array.isArray(message.content) ? message.content : []
    return parts
        .filter(part => part?.type === 'text' && typeof part.text === 'string')
        .map(part => part.text)
        .join('\n')
        .trim()
}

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

    key(ref) { return `${ref.type}:${ref.id}` }

    sessionId(ref) {
        const persona = this.getKnobs(ref)?.persona ?? 'default'
        return `qq-${persona}-${ref.type}-${ref.id}`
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
        // 同一条 agent scope 只装一次：宿主对重名 tools/section 是直接抛错的，
        // 而 ensure() 每回合都会走到这里。
        let state = this.composed.get(agentCtx)
        if (state === undefined) {
            state = { guard: false, stickers: false, sendFile: false, recall: false, poke: false, schedule: false, persona: false }
            this.composed.set(agentCtx, state)
        }
        if (options.mountPreset === true) {
            try {
                if (this.ctx.agentPresets?.mount !== undefined) {
                    // QQ 会话固定挂 qq-chat 模式：原生工具直连（不走 ptc 的 run_code 派发），
                    // 图片与工具结果单份注入。preset 没装上就退回宿主默认，机器人照常能跑。
                    let mounted = null
                    try { mounted = await this.ctx.agentPresets.mount(agentCtx, 'qq-chat') }
                    catch (error) { log('preset: qq-chat 挂不上，退回宿主默认', describe(error)) }
                    if (mounted === null) mounted = await this.ctx.agentPresets.mount(agentCtx, undefined)
                    log('preset: 已挂载', JSON.stringify({ id: mounted?.id ?? null, name: mounted?.name ?? null }))
                }
                else log('preset: 宿主没有 agentPresets 服务')
            }
            catch (error) { log('preset: 挂载失败', describe(error)) }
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
            try { this.installStickerTools(agentCtx, ref) }
            catch (error) { log('tools: 表情工具安装失败', describe(error)) }
        }
        if (!state.sendFile) {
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
        if (!state.schedule) {
            state.schedule = true
            try { this.installScheduleTool(agentCtx, ref) }
            catch (error) { log('tools: 定时唤醒工具安装失败', describe(error)) }
        }
        if (!state.persona) {
            state.persona = true
            try { this.installPersonaSection(agentCtx, ref) }
            catch (error) { log('prompt: 人设注入失败', describe(error)) }
        }
    }

    /**
     * 宿主自己 resume 出来的 agent（比如桌面端正开着这条会话）没走过我们的 setup，
     * 表情工具/人设段自然一样都没有。这里就地补上：agent.ctx 就是它自己的 scope。
     */
    async composeLive(live, ref) {
        try { this.ctx.approval?.setPolicy?.(live, 'never') }
        catch (error) { log('chat: approval 策略设置失败', describe(error)) }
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

    installStickerTools(agentCtx, ref) {
        // 宿主是 `tool.execute(args, exec)` 这样调的，进到 spec.execute 里的 this 是 spec 本身，
        // 不是 ChatBridge，所以方法内的依赖必须从闭包拿。
        const self = this
        const text = description => ({ type: 'string', description })
        // sticker_random 的统一说明文案：render 和投影 fallbackText 共用同一常量，保证逐字一致；
        // 不再塞进 value，避免模型 inspect(value) 的 JSON 里把同一段说明再抄一遍。
        const RANDOM_NOTE = '这是抽到的图，还没发到 QQ。多模态模型请看图：合适表情就 send_image(path=此路径) 发出去；截图/照片/宣传图等非表情就 sticker_remove(id=此文件名) 删掉再重抽。'
        const stickers = this.stickers
        const total = () => {
            try { return stickers.count() }
            catch { return 0 }
        }

        agentCtx.tools.register(asTool({
            name: 'sticker_search',
            description: '在收藏区（用户让你收藏、点名保存起来的表情图）里找图。用户具体点名要某张图时走这里——按用户描述的名字/意思检索。mode=keyword 用文件名关键词匹配（快，默认）；mode=rag 用多模态向量算语义相似（慢，需要预先算过向量，没算过会自动退回关键词）。收藏区以外的图（inbox 原图库）不在这里。',
            parameters: {
                type: 'object',
                properties: {
                    query: text('你想表达的意思，例如「无语」「开心」「撒娇」'),
                    limit: { type: 'integer', description: '返回几张，默认 5，最多 12' },
                    mode: { type: 'string', enum: ['keyword', 'rag'], description: '检索方式，默认 keyword' },
                },
                required: ['query'],
                additionalProperties: false,
            },
            output: {
                schema: {
                    type: 'object',
                    properties: {
                        mode: text('实际使用的检索方式'),
                        count: { type: 'integer' },
                        items: {
                            type: 'array',
                            items: {
                                type: 'object',
                                properties: {
                                    id: text('图集里的文件名（不含扩展名），直接传给 send_image'),
                                    score: { type: 'number' },
                                },
                                required: ['id'],
                                additionalProperties: false,
                            },
                        },
                    },
                    required: ['mode', 'count', 'items'],
                    additionalProperties: false,
                },
                render(args, value) {
                    if (value.count === 0) return '库里没有图（这是空库，或词太偏）'
                    return value.items.map((item, index) => `${index + 1}. ${item.id}`).join(' / ')
                },
            },
            async execute(args) {
                const limit = Math.max(1, Math.min(12, Number(args.limit ?? 5)))
                const query = String(args.query ?? '')
                if (args.mode === 'rag' && typeof self.embed === 'function') {
                    try {
                        const { vector } = await self.embed('text', query)
                        const hits = stickers.ragScores(vector)
                        if (hits.length > 0) {
                            const items = hits.slice(0, limit).map(hit => ({ id: hit.id, score: Number(hit.score ?? 0) }))
                            log('sticker: rag search', JSON.stringify({ query, hits: items.length, top: items[0]?.score, vectors: stickers.vectorCount() }))
                            return { mode: 'rag', count: items.length, items }
                        }
                        log('sticker: rag 无向量可用，退回文本向量', JSON.stringify({ query }))
                    }
                    catch (error) {
                        log('sticker: rag 失败，退回文本向量', describe(error))
                    }
                }
                if (args.mode === 'rag') {
                    const hits = stickers.textVectorSearch(query, limit)
                    if (hits.length > 0) {
                        const items = hits.map(hit => ({ id: hit.id, score: Number(hit.score ?? 0) }))
                        log('sticker: rag search', JSON.stringify({ query, hits: items.length, top: items[0]?.score }))
                        return { mode: 'rag', count: items.length, items }
                    }
                }                const items = stickers.search(query, limit).map(entry => ({ id: entry.id, score: Number(entry.score ?? 0) }))
                log('sticker: search', JSON.stringify({ query, hits: items.length }))
                return { mode: 'keyword', count: items.length, items }
            },
        }))

        agentCtx.tools.register(asTool({
            name: 'sticker_add',
            description: '把一张图加进收藏区（用户明确让你收藏/保存时才用）。必须给 caption：它会直接变成文件名（也就是这张图的标），以后用户点名时靠这个名字被检索到。没名字的图不允许入库。',
            parameters: {
                type: 'object',
                properties: {
                    path: text('图片在本机的绝对路径，例如 /path/to/image.jpg'),
                    caption: text('必填。这张图的标/一句话描述，会直接当文件名，例如「翻白眼无语」「开心蹦跳比耶」'),
                },
                required: ['path', 'caption'],
                additionalProperties: false,
            },
            output: {
                schema: {
                    type: 'object',
                    properties: {
                        ok: { type: 'boolean' },
                        id: text('入库后的文件名（不含扩展名）'),
                        note: text('说明'),
                        total: { type: 'integer', description: '图集现在有几张' },
                    },
                    required: ['ok'],
                    additionalProperties: false,
                },
                render(args, value) {
                    if (value.ok !== true) return `没入库：${value.note ?? ''}`
                    return `已入库「${value.id}」，图集现在 ${value.total} 张`
                },
            },
            async execute(args) {
                const caption = String(args.caption ?? '').trim()
                if (caption === '') return { ok: false, note: 'caption 必填：名字就是这张图的标' }
                const file = String(args.path ?? '').trim()
                let buffer
                try {
                    buffer = fs.readFileSync(file)
                }
                catch {
                    return { ok: false, note: `读不到文件：${file}` }
                }
                if (buffer.length === 0) return { ok: false, note: '文件是空的' }
                if (buffer.length > 8 * 1024 * 1024) return { ok: false, note: '文件超过 8MB' }
                const entry = stickers.add(buffer, { ext: path.extname(file).slice(1) || 'png', caption, from: 'tool' })
                return { ok: true, id: entry.id, note: `${entry.id}.${entry.ext}`, total: total() }
            },
        }))

        agentCtx.tools.register(asTool({
            name: 'sticker_remove',
            description: '从图集里彻底删掉一张图（用户点名要删，或随机抽到/发出的图被确认不合适、以后都不想再见到时用）。给文件名/id（sticker_search 返回的标，或 sticker_random 返回的 file 文件名）。收藏区的图会连同检索向量一起删；inbox 原图库里的图直接删文件。sticker_random 抽到非表情后就用它删掉再重抽。',
            parameters: {
                type: 'object',
                properties: {
                    id: text('要删掉的图的文件名/id（sticker_search 的标，或 sticker_random 返回的 file）'),
                },
                required: ['id'],
                additionalProperties: false,
            },
            output: {
                schema: {
                    type: 'object',
                    properties: {
                        ok: { type: 'boolean' },
                        id: text('删掉的文件名'),
                        note: text('说明'),
                        total: { type: 'integer', description: '图集现在有几张' },
                    },
                    required: ['ok'],
                    additionalProperties: false,
                },
                render(args, value) {
                    if (value.ok !== true) return `没删掉：${value.note ?? ''}`
                    return `已从${value.note ?? ''}删掉「${value.id}」，图集现在 ${value.total} 张`
                },
            },
            async execute(args) {
                const id = String(args.id ?? '').trim()
                if (id === '') return { ok: false, note: '要删的图标不能为空' }
                if (typeof stickers.remove !== 'function') return { ok: false, id, note: '这个渠道不支持删图' }
                try {
                    const entry = stickers.remove(id)
                    if (entry === null) return { ok: false, id, note: `图集里没有这张图（收藏区共 ${total()} 张）` }
                    return { ok: true, id: entry.id, note: entry.where, total: total() }
                }
                catch (error) {
                    return { ok: false, id, note: describe(error) }
                }
            },
        }))

        agentCtx.tools.register(asTool({
            name: 'send_image',
            description: '把一张图片发到当前 QQ 聊天。支持本机图片路径（path）、http(s) 图片直链（url），或从收藏区按 id/query 挑一张；可带 text 配文。QQ 不解析回复里的 Markdown 图片，要发图必须调用这个工具。发完如果返回 message_id，多模态模型会看到图，可确认是否合适；不合适用返回的 message_id 调 recall_msg 撤回。',
            parameters: {
                type: 'object',
                properties: {
                    path: text('本机图片文件的完整路径（sticker_random 返回的 path 就填这里）。给了 path 就忽略 url/id/query'),
                    url: text('http(s) 图片直链；和 path 二选一，给了 url 就忽略 id/query'),
                    id: text('收藏区里的文件名，例如「翻白眼无语」'),
                    query: text('没给 id 时，用这句话去收藏区搜一张'),
                    text: text('要一起发出去的文字（可选）'),
                },
                additionalProperties: false,
            },
            output: {
                schema: {
                    type: 'object',
                    properties: {
                        ok: { type: 'boolean' },
                        id: text('实际发出去的图'),
                        message_id: { type: 'integer', description: '发出去的消息 ID，用来撤回' },
                        note: text('说明'),
                    },
                    required: ['ok'],
                    additionalProperties: false,
                },
                render(args, value) {
                    return value.ok === true ? `已发图「${value.id}」（message_id=${value.message_id ?? 0}，不合适可撤回）` : `没发出去：${value.note ?? ''}`
                },
            },
            async execute(args, exec) {
                const extra = typeof args.text === 'string' && args.text.trim() !== '' ? args.text.trim() : ''
                // 优先用 path：sticker_random 抽出来给模型看过、确认合适的图，直接发这个文件。
                const directPath = typeof args.path === 'string' && args.path.trim() !== '' ? args.path.trim() : ''
                const rawUrl = typeof args.url === 'string' ? args.url.trim() : ''
                let file = null
                let label = ''
                if (directPath !== '') {
                    if (!fs.existsSync(directPath)) return { ok: false, note: `找不到文件：${directPath}` }
                    file = directPath
                    label = path.basename(directPath)
                }
                else if (rawUrl !== '') {
                    if (!/^https?:\/\//i.test(rawUrl)) return { ok: false, note: 'url 只支持 http(s) 图片直链' }
                    file = rawUrl
                    try { label = decodeURIComponent(path.basename(new URL(rawUrl).pathname)) || rawUrl }
                    catch { label = rawUrl }
                }
                else {
                    let entry = null
                    if (typeof args.id === 'string' && args.id.trim() !== '') {
                        entry = stickers.byId(args.id.trim())
                        if (entry === null) {
                            const hits = stickers.search(args.id.trim(), 1)
                            entry = hits[0] ?? null
                        }
                    }
                    else if (typeof args.query === 'string' && args.query.trim() !== '') {
                        entry = stickers.search(args.query.trim(), 1)[0] ?? null
                    }
                    if (entry === null) return { ok: false, note: `库里找不到这张图（图集共 ${total()} 张）` }
                    file = entry.file
                    label = entry.id
                }
                if (typeof self.sendImage !== 'function') return { ok: false, id: label, note: '这个渠道发不了图' }
                let messageId = 0
                try {
                    // sendImage(ref, file, text)：有配文时它自己先发字再发图。
                    messageId = Number(await self.sendImage(ref, file, extra)) || 0
                }
                catch (error) {
                    return { ok: false, id: label, note: describe(error) }
                }
                const value = { ok: true, id: label, message_id: messageId }
                // 多模态模型：把刚发的图作为图像附件塞回工具结果，当场就能看到画面。
                // 本轮 sticker_random 已经给模型看过同一张图就不再重复贴——同一张图别进上下文两遍。
                const isRemote = /^https?:\/\//i.test(file)
                const attachment = messageId !== 0 && !isRemote ? await self.admitImage(self.ctx, exec, ref, file) : null
                if (attachment !== null) {
                    rememberProjection(exec, value, [{ type: 'text', text: `已发图「${label}」（message_id=${messageId}，不合适可撤回）` }], [
                        { type: 'text', text: `已发图「${label}」（message_id=${messageId}，不合适可用 recall_msg 撤回后道歉）` },
                        { type: 'image', attachment },
                    ])
                }
                return value
            },
            projectContent,
        }))

        // 随机抽图：只把图交给模型过目，不直接发到 QQ。模型确认合适再 send_image(path=...)。
        agentCtx.tools.register(asTool({
            name: 'sticker_random',
            description: '从原图库（inbox）里随机抽一张图，先只给你自己看，不直接发到 QQ。抽的是所有图片，可能是截图、拍照、宣传图等非表情。如果你是多模态模型，结果里会带上这张图：看一眼——是合适的表情就用 send_image 并把 path 填成返回的路径发出去；是截图/照片/宣传图等非表情就用 sticker_remove 删掉它再重新抽。非多模态模型看不到画面，请慎用本工具，改用 sticker_search。',
            parameters: {
                type: 'object',
                properties: {},
                additionalProperties: false,
            },
            output: {
                schema: {
                    type: 'object',
                    properties: {
                        ok: { type: 'boolean' },
                        file: text('抽到的文件名'),
                        path: text('抽到图片的本机完整路径，确认合适后填给 send_image 的 path'),
                        note: text('说明'),
                    },
                    required: ['ok'],
                    additionalProperties: false,
                },
                render(args, value) {
                    return value.ok === true ? `抽到一张图「${value.file}」：${value.path}\n${RANDOM_NOTE}` : `抽图失败：${value.note ?? ''}`
                },
            },
            async execute(args, exec) {
                const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'])
                let files = []
                try {
                    files = fs.readdirSync(stickers.inbox)
                        .filter(name => IMAGE_EXTS.has(path.extname(name).slice(1).toLowerCase()))
                        .sort()
                }
                catch (error) {
                    return { ok: false, note: `读不到图库：${describe(error)}` }
                }
                if (files.length === 0) return { ok: false, note: '图库（inbox）里没有图' }
                const picked = files[Math.floor(Math.random() * files.length)]
                const file = path.join(stickers.inbox, picked)
                log('sticker: random 抽图（未发送）', picked)
                // JSON 只留机器字段（ok/file/path）；说明只说一遍——由 render/投影那份带图 content 说。
                const value = {
                    ok: true,
                    file: picked,
                    path: file,
                }
                const attachment = await self.admitImage(self.ctx, exec, ref, file)
                if (attachment !== null) {
                    // fallbackContent 必须和 render() 产出逐字一致，投影门才放行。
                    const fallbackText = `抽到一张图「${picked}」：${file}\n${RANDOM_NOTE}`
                    rememberProjection(exec, value, [{ type: 'text', text: fallbackText }], [
                        { type: 'text', text: fallbackText },
                        { type: 'image', attachment },
                    ])
                }
                return value
            },
            projectContent,
        }))
    }

    /**
     * 发文件工具：把本机文件发给当前 QQ 聊天。私聊直接甩文件，群聊传进群文件。
     * 和表情工具一起装在同一条 agent scope 里，受 composed 的 stickers 标志保护。
     */
    installSendFileTool(agentCtx, ref) {
        const self = this
        const text = description => ({ type: 'string', description })

        agentCtx.tools.register(asTool({
            name: 'send_file',
            description: '把本机上的一个文件发给当前 QQ 聊天。私聊直接发文件给对方，群聊传到群文件。发文字请直接回复，发图片用 send_image；这个只管普通文件。',
            parameters: {
                type: 'object',
                properties: {
                    path: text('文件的绝对路径，例如 /path/to/notes.md'),
                    name: text('对方看到的文件名，可选，默认用原文件名'),
                },
                required: ['path'],
                additionalProperties: false,
            },
            output: {
                schema: {
                    type: 'object',
                    properties: {
                        ok: { type: 'boolean' },
                        file: text('实际发出去的文件路径'),
                        note: text('说明'),
                    },
                    required: ['ok'],
                    additionalProperties: false,
                },
                render(args, value) {
                    return value.ok === true ? `已发文件 ${value.file}` : `没发出去：${value.note ?? ''}`
                },
            },
            timeoutMs: 180000,
            async execute(args) {
                const file = String(args.path ?? '').trim()
                if (file === '') return { ok: false, note: '没给路径' }
                if (typeof self.sendFile !== 'function') return { ok: false, file, note: '这个渠道发不了文件' }
                try {
                    const name = typeof args.name === 'string' && args.name.trim() !== ''
                        ? args.name.trim()
                        : path.basename(file)
                    await self.sendFile(ref, file, name)
                }
                catch (error) {
                    return { ok: false, file, note: describe(error) }
                }
                return { ok: true, file }
            },
        }))
    }

    /**
     * 撤回消息：模型看到自己发的图/文字不合适时，用 message_id 撤回。
     * message_id 来自 send_image / sticker_random / send_text 的工具结果。
     */
    installRecallTool(agentCtx, ref) {
        const self = this
        agentCtx.tools.register(asTool({
            name: 'recall_msg',
            description: '撤回本机器人刚发的一条消息。传 message_id（send_image / sticker_random / send_text 的结果里会给）。发现发错图或说错话时用它撤掉，然后重新发言道歉。',
            parameters: {
                type: 'object',
                properties: {
                    message_id: { type: 'integer', description: '要撤回的消息 ID，来自发消息工具的结果' },
                },
                required: ['message_id'],
                additionalProperties: false,
            },
            output: {
                schema: {
                    type: 'object',
                    properties: {
                        ok: { type: 'boolean' },
                        message_id: { type: 'integer' },
                        note: { type: 'string', description: '说明' },
                    },
                    required: ['ok'],
                    additionalProperties: false,
                },
                render(args, value) {
                    return value.ok === true ? `已撤回消息 ${value.message_id}` : `撤回失败：${value.note ?? ''}`
                },
            },
            async execute(args) {
                const id = Number(args.message_id)
                if (!Number.isSafeInteger(id) || id === 0) return { ok: false, note: 'message_id 无效' }
                if (typeof self.recall !== 'function') return { ok: false, message_id: id, note: '这个渠道不支持撤回' }
                try {
                    await self.recall(ref, id)
                    log('recall: 撤回', ref.type, ref.id, id)
                    return { ok: true, message_id: id }
                }
                catch (error) {
                    return { ok: false, message_id: id, note: describe(error) }
                }
            },
        }))
    }

    /**
     * 戳一戳：调 OneBot send_poke（群聊戳成员、私聊戳对方）。
     * 群聊不传 user_id 时默认戳最近发言的人，省得模型不知道成员 QQ 号。
     */
    installPokeTool(agentCtx, ref) {
        const self = this
        agentCtx.tools.register(asTool({
            name: 'poke',
            description: '戳一戳（拍一拍）当前 QQ 聊天里的某个人，对方会收到窗口抖动。群聊传 user_id 戳指定成员；不传就戳最近在群里发言的人。私聊不用传参数，戳对方。适合玩闹互动或想引起对方注意时用，注意分寸，别连续刷。',
            parameters: {
                type: 'object',
                properties: {
                    user_id: { type: 'string', description: '要戳的 QQ 号；群聊可选（默认最近发言的人），私聊忽略本参数' },
                },
                additionalProperties: false,
            },
            output: {
                schema: {
                    type: 'object',
                    properties: {
                        ok: { type: 'boolean' },
                        user_id: { type: 'string', description: '实际戳的 QQ 号' },
                        note: { type: 'string', description: '失败原因' },
                    },
                    required: ['ok'],
                    additionalProperties: false,
                },
                render(args, value) {
                    return value.ok === true ? `已戳一戳 ${value.user_id}` : `戳一戳失败：${value.note ?? ''}`
                },
            },
            async execute(args) {
                const raw = String(args?.user_id ?? '').trim()
                let userId = raw
                if (ref.type !== 'group') {
                    userId = String(ref.id)
                }
                else if (raw === '') {
                    userId = typeof self.lastSender === 'function' ? String(self.lastSender(ref.id) ?? '') : ''
                    if (userId === '') return { ok: false, note: '这个群还没有发言记录，先传 user_id' }
                }
                if (!/^\d{5,11}$/.test(userId)) return { ok: false, user_id: userId, note: 'user_id 无效' }
                if (typeof self.poke !== 'function') return { ok: false, user_id: userId, note: '这个渠道不支持戳一戳' }
                try {
                    await self.poke(ref, userId)
                    log('poke: 戳一戳', ref.type, ref.id, userId)
                    return { ok: true, user_id: userId }
                }
                catch (error) {
                    return { ok: false, user_id: userId, note: describe(error) }
                }
            },
        }))
    }

    /**
     * 定时唤醒工具：只登记任务就立即返回，倒计时在后台，不会占住 Agent 回合或 QQ 消息队列。
     * 到点后的唤醒由 WakeScheduler 调 bridge.turn，回复再走 deliver 发回当前 QQ 聊天。
     */
    installScheduleTool(agentCtx, ref) {
        const self = this
        const text = description => ({ type: 'string', description })
        const integer = description => ({ type: 'integer', description })

        agentCtx.tools.register(asTool({
            name: 'schedule_wake',
            description: '设置一次性定时唤醒。调用本工具只在后台登记后就立即返回，不会等待倒计时，你也不要耗着等它。到点时系统会给你发一条消息，开头是「这条定时消息唤醒了你。」；如果你填了 text 备注，备注会原样附在消息里。你的回复会自动发回当前 QQ 聊天。两种时间方式二选一：(1) after_seconds：多少秒之后唤醒，间隔由你自己换算成总秒数；(2) year、month、day、hour、minute、second（秒可选，默认 0）：按本机时区的具体时间唤醒。',
            parameters: {
                type: 'object',
                properties: {
                    after_seconds: { type: 'number', description: '多少秒之后唤醒，必须大于 0；自己把想要的时间间隔换算成总秒数。与具体时间字段二选一' },
                    year: integer('具体时间的年份（本机时区，例如 2026）'),
                    month: integer('具体时间的月份 1-12'),
                    day: integer('具体时间的日期 1-31'),
                    hour: integer('具体时间的小时 0-23（24 小时制）'),
                    minute: integer('具体时间的分钟 0-59'),
                    second: integer('具体时间的秒 0-59；可选，不填默认 0'),
                    text: text('可选备注。到点唤醒时原样附在「这条定时消息唤醒了你。」后面'),
                },
                additionalProperties: false,
            },
            output: {
                schema: {
                    type: 'object',
                    properties: {
                        ok: { type: 'boolean' },
                        id: text('定时任务 id'),
                        scheduled_at: text('实际唤醒时间，本机时区 YYYY-MM-DD HH:mm:ss'),
                        timezone: text('本机时区名'),
                        delay_seconds: { type: 'number', description: '距离唤醒还有多少秒' },
                        note: text('失败原因'),
                    },
                    required: ['ok'],
                    additionalProperties: false,
                },
                render(args, value) {
                    if (value.ok !== true) return `定时唤醒设置失败：${value.note ?? '未知原因'}`
                    const remark = typeof args.text === 'string' && args.text.trim() !== ''
                        ? `；备注：${args.text.trim()}`
                        : ''
                    return `已设置定时唤醒：${value.scheduled_at}（${value.timezone}，约 ${value.delay_seconds} 秒后）${remark}。已交给后台计时，到点会唤醒你，不用在这里等。`
                },
            },
            async execute(args) {
                if (self.scheduler === null) return { ok: false, note: '定时唤醒服务没有启用' }
                const result = self.scheduler.schedule(args, ref)
                if (!result.ok) return { ok: false, note: result.note }
                log('wake: 工具登记', result.task.id, ref.type, ref.id, result.scheduledAtLocal)
                return {
                    ok: true,
                    id: result.task.id,
                    scheduled_at: result.scheduledAtLocal,
                    timezone: result.timezone,
                    delay_seconds: result.delaySeconds,
                }
            },
        }))
    }

    /**
     * 人设与技能走系统提示（每步装配时现算），所以改完文件下一句话就生效；
     * 工作区 AGENTS.md 只留渠道说明，避免同一段人设进提示词两遍。
     */
    installPersonaSection(agentCtx, ref) {
        const prompt = agentCtx.systemPrompt
        if (prompt?.section === undefined) {
            log('prompt: 宿主没有 systemPrompt 服务，人设只能走 AGENTS.md')
            return
        }
        prompt.section({
            name: 'qq:persona',
            order: 24,
            interpolate: false,
            text: () => {
                const knobs = this.getKnobs(ref)
                const persona = renderPersonaText(knobs)
                const skills = renderSkills(personaRoot(knobs), enabledSkills(knobs))
                if (persona === '') return ''
                const head = `[QQ 人设：${knobs.persona ?? 'default'}]\n这里的每句话都会作为 QQ 消息发出去；用户消息来自 QQ（群聊/私聊），不是本地终端。`
                return [head, persona, skills].filter(part => part !== '').join('\n\n')
            },
        })
        log('prompt: 已挂人设段', this.getKnobs(ref)?.persona ?? 'default')
    }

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

    async turn(ref, text, extraParts = []) {
        const key = this.key(ref)
        return this.queue(key, async () => {
            // 新的一轮：清掉上一轮「已给模型看过的图」记录。
            this.seenImages.delete(key)
            const entry = await this.ensure(ref)
            const timeoutMs = this.getKnobs(ref)?.reply?.turnTimeoutMs ?? 0
            const capture = this.captureFor(entry.sessionId, timeoutMs)
            try { this.ctx.approval?.setPolicy?.(entry.agent, 'never') } catch { /* ignore */ }
            log('turn: followup', entry.sessionId, JSON.stringify(text.slice(0, 60)))
            entry.agent.followup(makeUserMessage(text, extraParts))
            const result = await capture.promise
            log('turn: 收到事件', result.types.join(','))
            if (result.errors.length > 0) log('turn: 事件里有错误', result.errors.join(' | '))
            log('turn: 完成', entry.sessionId, `${result.text.length} 字`)
            return result.text
        })
    }

    disposeAll() {
        this.capture.clear()
        this.chats.clear()
        this.seenImages.clear()
    }
}
