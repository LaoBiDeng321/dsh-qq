import { AsyncLocalStorage } from 'node:async_hooks'

const GLOBAL_KEY = Symbol.for('dsh-qq.requestSizeMeter')

/**
 * 测量每个 QQ 聊天回合里真正发给模型接口的请求体字节数。
 *
 * DSH 的 llm/stream 事件只给出转换前的请求对象；pi-ai 在 adapter 内部才把
 * 消息、图片等内容序列化成 JSON。这里用 AsyncLocalStorage 给当前模型调用做上
 * 会话标记，并在 globalThis.fetch 外再包一层：只记录这次调用里实际出站的
 * body 长度（Uint8），按回合取最大值。
 */
export class RequestSizeMeter {
    constructor() {
        this.storage = new AsyncLocalStorage()
        this.sessions = new Map()
        this.installed = false
        this.originalFetch = null
        this.wrapper = null
    }

    /** 每个回合开始时调用：清零该会话本回合的请求体峰值并开始跟踪。 */
    begin(sessionId) {
        if (typeof sessionId !== 'string' || sessionId === '') return
        this.sessions.set(sessionId, { bytes: 0, requests: 0 })
    }

    /** 该会话本回合里见过的最大的请求体字节数；没抓到任何请求时返回 null。 */
    peakBytes(sessionId) {
        const state = this.sessions.get(sessionId)
        if (state === undefined || state.requests === 0) return null
        return state.bytes
    }

    note(sessionId, bytes) {
        const state = this.sessions.get(sessionId)
        if (state === undefined || !Number.isFinite(bytes) || bytes < 0) return
        state.requests += 1
        if (bytes > state.bytes) state.bytes = bytes
    }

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
            ctx.on('llm/stream', (options, next) => this.stream(options, next), { global: true, prepend: true })
        }
        globalThis[GLOBAL_KEY] = this
        this.installed = true
    }

    /** 包住 llm/stream 的 next() 迭代，让异步上下文覆盖到 adapter 内部真正发 fetch 的时刻。 */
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
                    const result = await storage.run(store, () => iterator.next())
                    if (result.done === true) return
                    yield result.value
                }
            }
            finally {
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
        if (globalThis[GLOBAL_KEY] === this) delete globalThis[GLOBAL_KEY]
        this.wrapper = null
        this.originalFetch = null
    }
}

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
