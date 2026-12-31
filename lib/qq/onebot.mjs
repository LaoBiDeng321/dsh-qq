import { describe, log } from '../log.mjs'
import { toOneBotMessage } from './faces.mjs'

const RECONNECT_MS = 5000

async function resolveWebSocket() {
    if (typeof globalThis.WebSocket === 'function') return globalThis.WebSocket
    const mod = await import('ws')
    return mod.default ?? mod.WebSocket
}

/** OneBot v11 正向 WebSocket 客户端（连 SnowLuma / NapCat 的 3001）。 */
export class OneBot {
    constructor({ url, token, botUin }, handlers = {}) {
        this.url = url
        this.token = token ?? ''
        this.botUin = botUin ?? 0
        this.handlers = handlers
        this.socket = null
        this.pending = new Map()
        this.seq = 0
        this.stopped = false
        this.timer = null
        this.connected = false
    }

    on(event, handler) { this.handlers[event] = handler }

    async start() {
        this.stopped = false
        const WebSocketImpl = await resolveWebSocket()
        this.WebSocketImpl = WebSocketImpl
        this.connect()
    }

    stop() {
        this.stopped = true
        if (this.timer !== null) { clearTimeout(this.timer); this.timer = null }
        try { this.socket?.close() } catch { /* ignore */ }
        this.socket = null
        this.connected = false
    }

    connect() {
        if (this.stopped) return
        const sep = this.url.includes('?') ? '&' : '?'
        const target = this.token === '' ? this.url : `${this.url}${sep}access_token=${encodeURIComponent(this.token)}`
        let socket
        try { socket = new this.WebSocketImpl(target) } catch (error) {
            log('onebot: connect threw', describe(error))
            this.scheduleReconnect()
            return
        }
        this.socket = socket
        socket.addEventListener('open', () => {
            this.connected = true
            log('onebot: connected', this.url)
            this.handlers.onStatus?.('connected')
            this.probeSelf()
        })
        socket.addEventListener('message', event => {
            let payload
            try { payload = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data)) } catch { return }
            this.dispatch(payload)
        })
        socket.addEventListener('close', () => {
            this.connected = false
            log('onebot: closed')
            this.handlers.onStatus?.('closed')
            for (const [, entry] of this.pending) entry.reject(new Error('onebot disconnected'))
            this.pending.clear()
            this.scheduleReconnect()
        })
        socket.addEventListener('error', event => {
            log('onebot: socket error', describe(event?.message ?? 'error'))
            this.scheduleReconnect()
        })
    }

    scheduleReconnect() {
        if (this.stopped) return
        if (this.timer !== null) return
        this.timer = setTimeout(() => {
            this.timer = null
            this.connect()
        }, RECONNECT_MS)
    }

    async probeSelf() {
        try {
            const info = await this.call('get_login_info', {})
            if (info?.user_id !== undefined) {
                this.botUin = Number(info.user_id)
                log('onebot: self_id', info.user_id, info.nickname ?? '')
                this.handlers.onSelf?.(this.botUin)
            }
        }
        catch (error) { log('onebot: get_login_info failed', describe(error)) }
    }

    call(action, params = {}, timeoutMs = 15000) {
        if (!this.socket || !this.connected) return Promise.reject(new Error('onebot not connected'))
        const echo = `dshqq-${++this.seq}`
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.pending.delete(echo)
                reject(new Error(`onebot ${action} timeout`))
            }, timeoutMs)
            this.pending.set(echo, {
                resolve: value => { clearTimeout(timer); resolve(value) },
                reject: error => { clearTimeout(timer); reject(error) },
            })
            try { this.socket.send(JSON.stringify({ action, params, echo })) }
            catch (error) {
                clearTimeout(timer)
                this.pending.delete(echo)
                reject(error)
            }
        })
    }

    dispatch(payload) {
        if (payload.echo !== undefined && this.pending.has(payload.echo)) {
            const entry = this.pending.get(payload.echo)
            this.pending.delete(payload.echo)
            if (payload.status === 'failed' || payload.retcode !== 0) {
                entry.reject(new Error(`${payload.retcode}: ${payload.message ?? payload.wording ?? 'failed'}`))
                return
            }
            entry.resolve(payload.data ?? {})
            return
        }
        const kind = payload.post_type
        if (kind === 'message' || kind === 'message_sent') this.handlers.onMessage?.(payload)
        else if (kind === 'notice') this.handlers.onNotice?.(payload)
        else if (kind === 'request') this.handlers.onRequest?.(payload)
        else if (kind === 'meta_event') this.handlers.onMeta?.(payload)
    }

    sendPrivate(userId, text) {
        return this.call('send_private_msg', { user_id: Number(userId), message: toOneBotMessage(text) })
    }

    sendGroup(groupId, text) {
        return this.call('send_group_msg', { group_id: Number(groupId), message: toOneBotMessage(text) })
    }

    send(ref, text) {
        return ref.type === 'group' ? this.sendGroup(ref.id, text) : this.sendPrivate(ref.id, text)
    }

    /**
     * 发文件走「上传」接口，不是消息段：私聊 upload_private_file 直接把文件甩给对方，
     * 群聊 upload_group_file 传进群文件。两个都很慢，超时给足 180s。
     * SnowLuma 的 stageSourceToDisk 接受裸本地路径 / file:// URL / base64://，这里统一转 file://。
     */
    sendFile(ref, file, name) {
        const label = name === undefined || name === null ? '' : String(name)
        const source = /^[a-zA-Z]:[\\/]/.test(file) ? `file:///${file.replace(/\\/g, '/')}` : file
        if (ref.type === 'group') {
            return this.call('upload_group_file', { group_id: Number(ref.id), file: source, name: label, folder_id: '/' }, 180000)
        }
        return this.call('upload_private_file', { user_id: Number(ref.id), file: source, name: label }, 180000)
    }
}
