import { AsyncLocalStorage } from 'node:async_hooks'

const GLOBAL_KEY = Symbol.for('dsh-qq.requestSizeMeter')

/**
 * 测量每个 QQ 聊天回合里真正发给模型接口的请求体字节数。
 *
 * 口径（与 README / 配置项 handover.packageMb 对应）：
 * - “模型请求体”指真正发出到模型接口的 HTTP body 的字节数，按 UTF-8 编码后的字节数计，
 *   不是会话文件大小，不是字符串长度，也不是转换前 JS 对象的估算值。
 * - 图片等二进制内容在 body 中是 base64 或原始字节，所以同一段对话的请求体会比纯文本大很多。
 * - 一个回合内可能调用模型多次（工具调用、多轮生成等），每次请求体大小不同；
 *   网关按单次请求拦截，所以只记录本回合的最大值（peak），超过阈值即代表至少有一次请求会超限。
 * - 只有经 begin() 登记过的 QQ 会话才跟踪；其他普通 DSH 会话完全不受影响。
 *
 * DSH 的 llm/stream 事件只给出转换前的请求对象；pi-ai 在 adapter 内部才把
 * 消息、图片等内容序列化成 JSON。这里用 AsyncLocalStorage 给当前模型调用做上
 * 会话标记，并在 globalThis.fetch 外再包一层：只记录这次调用里实际出站的
 * body 长度（Uint8），按回合取最大值。
 */
export class RequestSizeMeter {
    constructor() {
        // AsyncLocalStorage 保存 { sessionId }，让 adapter 内部稍后发起的 fetch 仍能归属到发起它的会话。
        this.storage = new AsyncLocalStorage()
        // sessionId -> { bytes: 本回合峰值, requests: 本回合抓到的模型请求次数 }，begin() 时清零。
        this.sessions = new Map()
        this.installed = false
        this.originalFetch = null
        this.wrapper = null
    }

    /**
     * 每个回合开始时调用：清零该会话本回合的请求体峰值并开始跟踪。
     * 在 bridge.runTurn 一开始就调用，保证整理回合、普通回合、新窗口首轮各自独立计量，
     * 不会把上一轮的峰值带到下一轮（否则换窗口后新窗口会被旧峰值误触发）。
     */
    begin(sessionId) {
        if (typeof sessionId !== 'string' || sessionId === '') return
        this.sessions.set(sessionId, { bytes: 0, requests: 0 })
    }

    /**
     * 该会话本回合里见过的最大的请求体字节数（峰值）；
     * 没抓到任何请求时返回 null，交给调用方区分“没测到”和“测得 0 字节”。
     */
    peakBytes(sessionId) {
        const state = this.sessions.get(sessionId)
        if (state === undefined || state.requests === 0) return null
        return state.bytes
    }

    note(sessionId, bytes) {
        const state = this.sessions.get(sessionId)
        if (state === undefined || !Number.isFinite(bytes) || bytes < 0) return
        state.requests += 1
        // 只保留最大值：阈值针对单次模型请求，本回合任何一次请求体超限都意味着随后可能被拒绝。
        if (bytes > state.bytes) state.bytes = bytes
    }

    /**
     * 安装测量钩子。整个进程只保留一个有效实例；热重载时先 dispose 旧实例，避免 fetch 被重复包裹。
     * 1) 包住 globalThis.fetch，在调用原 fetch 前读取 init/Request 的 body 字节数并记到当前 ALS 会话；
     * 2) 监听 llm/stream 瀑布流事件，把 next() 返回的异步迭代器包进同一个 ALS 上下文。
     * 测量或包装失败都只记录不到数，绝不影响正常 fetch/流式响应。
     */
    install(ctx) {
        if (this.installed) return
        const previous = globalThis[GLOBAL_KEY]
        if (previous !== undefined && previous !== null && previous !== this && typeof previous.dispose === 'function') {
            try { previous.dispose() } catch { /* 旧实例清理失败不影响新实例 */ }
        }

        const original = globalThis.fetch
        if (typeof original === 'function') {
            const meter = this
            const wrapper = async function (input, init) {
                const store = meter.storage.getStore()
                if (store !== undefined && store !== null) {
                    try {
                        const bytes = await measureBody(input, init)
                        if (bytes !== null) meter.note(store.sessionId, bytes)
                    }
                    catch { /* 测量失败不影响正常请求 */ }
                }
                return original.call(globalThis, input, init)
            }
            this.originalFetch = original
            this.wrapper = wrapper
            globalThis.fetch = wrapper
        }

        if (typeof ctx?.on === 'function') {
            // prepend + global：尽量包在 adapter 外层，确保流式调用内部所有 fetch 都在 ALS 上下文里。
            ctx.on('llm/stream', (options, next) => this.stream(options, next), { global: true, prepend: true })
        }
        globalThis[GLOBAL_KEY] = this
        this.installed = true
    }

    /**
     * 包住 llm/stream 的 next() 迭代，让异步上下文覆盖到 adapter 内部真正发 fetch 的时刻。
     * 只有 options.sessionId 已由 begin() 登记（即 QQ 聊天会话）才进入计量，其他会话原样透传 next()。
     * 迭代器每次 next()/return() 都重新在 store 的 ALS 上下文里执行，避免流式生成跨 await 丢失会话归属。
     */
    stream(options, next) {
        if (!this.installed) return next()
        const sessionId = options?.sessionId
        if (typeof sessionId !== 'string' || !this.sessions.has(sessionId)) return next()
        const store = { sessionId }
        const inner = this.storage.run(store, () => next())
        const storage = this.storage
        return (async function* () {
            const iterator = inner[Symbol.asyncIterator]()
            try {
                while (true) {
                    // 流的消费方可能已经离开 llm/stream 调用栈，每次拉取都显式带上会话 store。
                    const result = await storage.run(store, () => iterator.next())
                    if (result.done === true) return
                    yield result.value
                }
            }
            finally {
                // 消费方提前 break/抛错时把 return() 也放回同一上下文，让 adapter 正常收尾。
                if (typeof iterator.return === 'function') {
                    await storage.run(store, () => iterator.return())
                }
            }
        })()
    }

    dispose() {
        if (!this.installed) return
        this.installed = false
        this.sessions.clear()
        if (this.wrapper !== null && globalThis.fetch === this.wrapper) {
            globalThis.fetch = this.originalFetch
        }
        // 只有全局槽位仍指向自己时才删除，避免误删后来安装的新实例。
        if (globalThis[GLOBAL_KEY] === this) delete globalThis[GLOBAL_KEY]
        this.wrapper = null
        this.originalFetch = null
    }
}

/**
 * 从 fetch 的 input / init 中取出真正要发送的 body 的字节数。
 * 支持：字符串（按 UTF-8 计）、Uint8Array/ArrayBuffer/其他 ArrayBufferView、
 * URLSearchParams（序列化后按 UTF-8 计）、Blob（size），以及没有 init.body 的 Request（clone 后读 body）。
 * 其余无法同步/无损得知大小的流式 body 返回 null，表示本次不计入，而不是按 0 计。
 */
async function measureBody(input, init) {
    const body = init?.body
    if (typeof body === 'string') return Buffer.byteLength(body, 'utf8')
    if (body instanceof Uint8Array) return body.byteLength
    if (body instanceof ArrayBuffer) return body.byteLength
    if (ArrayBuffer.isView(body)) return body.byteLength
    if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
        return Buffer.byteLength(body.toString(), 'utf8')
    }
    if (typeof Blob !== 'undefined' && body instanceof Blob) return body.size
    if ((body === undefined || body === null) && typeof Request !== 'undefined' && input instanceof Request) {
        const copy = input.clone()
        return (await copy.arrayBuffer()).byteLength
    }
    return null
}
