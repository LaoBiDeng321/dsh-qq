import { describe, log } from '../log.mjs'
import { toOneBotMessage } from './faces.mjs'

const RECONNECT_MS = 5000

async function resolveWebSocket() {
    if (typeof globalThis.WebSocket === 'function') return globalThis.WebSocket
    const mod = await import('ws')
    return mod.default ?? mod.WebSocket
}

/** OneBot v11 正向 WebSocket 客户端（连 SnowLuma / NapCat / 内置 Napuketto 的 3001）。 */
export class OneBot {
    constructor({ url, token, botUin }, handlers = {}) {
        this.url = url
        this.token = token ?? ''
        this.botUin = botUin ?? 0
        this.handlers = handlers
        this.socket = null
        this.WebSocketImpl = null
        this.pending = new Map()
        this.seq = 0
        this.stopped = false
        this.timer = null
        this.connected = false
        this.backend = ''
        // 每次重连/重配换一代；旧 socket 的迟到事件不能污染新连接。
        this.generation = 0
    }

    on(event, handler) { this.handlers[event] = handler }

    async start() {
        this.stopped = false
        const generation = this.generation
        const impl = await resolveWebSocket()
        if (this.stopped || generation !== this.generation) return
        this.WebSocketImpl = impl
        this.connect()
    }

    _clear_timer() {
        if (this.timer !== null) {
            clearTimeout(this.timer)
            this.timer = null
        }
    }

    _reject_pending(message) {
        for (const [, entry] of this.pending) entry.reject(new Error(message))
        this.pending.clear()
    }

    _close_socket() {
        const socket = this.socket
        this.socket = null
        if (socket !== null) {
            try { socket.close() } catch { /* already closed */ }
        }
    }

    stop() {
        this.stopped = true
        this.generation += 1
        this._clear_timer()
        this._close_socket()
        this.connected = false
        this.backend = ''
        this._reject_pending('onebot stopped')
    }

    /**
     * 设置页切到新的运行时端点时热重配：旧连接的事件全部作废，新连接沿用原 handlers。
     * 返回是否已发起新连接；失败留给 onStatus/自动重连报告。
     */
    async reconfigure({ url, token, botUin } = {}) {
        const generation = ++this.generation
        this._clear_timer()
        if (url !== undefined) this.url = String(url ?? '')
        if (token !== undefined) this.token = String(token ?? '')
        if (botUin !== undefined) this.botUin = botUin ?? 0
        this._reject_pending('onebot reconfigured')
        this._close_socket()
        this.connected = false
        this.backend = ''
        if (this.stopped) return false
        if (typeof this.WebSocketImpl !== 'function') {
            let impl
            try { impl = await resolveWebSocket() } catch (error) {
                log('onebot: resolve websocket failed', describe(error))
                return false
            }
            if (this.stopped || generation !== this.generation) return false
            this.WebSocketImpl = impl
        }
        this.connect()
        return true
    }

    connect() {
        if (this.stopped || typeof this.WebSocketImpl !== 'function') return
        const generation = this.generation
        const sep = this.url.includes('?') ? '&' : '?'
        const target = this.token === '' ? this.url : `${this.url}${sep}access_token=${encodeURIComponent(this.token)}`
        let socket
        try { socket = new this.WebSocketImpl(target) } catch (error) {
            log('onebot: connect threw', describe(error))
            this.scheduleReconnect()
            return
        }
        this.socket = socket
        const current = () => generation === this.generation && this.socket === socket
        socket.addEventListener('open', () => {
            if (!current()) { try { socket.close() } catch { /* ignore */ } return }
            this.connected = true
            log('onebot: connected', this.url)
            this.handlers.onStatus?.('connected')
            void this.probeSelf()
        })
        socket.addEventListener('message', event => {
            if (!current()) return
            let payload
            try { payload = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data)) } catch { return }
            this.dispatch(payload)
        })
        socket.addEventListener('close', () => {
            if (!current()) return
            this.socket = null
            this.connected = false
            this.backend = ''
            log('onebot: closed')
            this.handlers.onStatus?.('closed')
            this._reject_pending('onebot disconnected')
            this.scheduleReconnect()
        })
        socket.addEventListener('error', event => {
            if (!current()) return
            log('onebot: socket error', describe(event?.message ?? 'error'))
            this.scheduleReconnect()
        })
    }

    scheduleReconnect() {
        if (this.stopped) return
        if (this.timer !== null) return
        this.timer = setTimeout(() => {
            this.timer = null
            if (this.stopped) return
            this._close_socket()
            this.connected = false
            this.backend = ''
            this.connect()
        }, RECONNECT_MS)
    }

    async probeSelf() {
        const generation = this.generation
        try {
            const [info, version] = await Promise.all([
                this.call('get_login_info', {}),
                this.call('get_version_info', {}, 8000).catch(() => null),
            ])
            if (generation !== this.generation) return
            const app = String(version?.app_name ?? version?.appName ?? '').toLowerCase()
            this.backend = app.includes('napuketto') ? 'napuketto' : ''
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
        if (action === 'send_poke' && this.backend === 'napuketto') {
            return Promise.reject(new Error('Napuketto 暂不支持发送戳一戳（send_poke）'))
        }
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
     * 本地路径交给 Napuketto 时，其 media.localMediaRoots 必须覆盖文件所在目录。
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
