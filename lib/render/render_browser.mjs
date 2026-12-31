import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const KEEP_RENDERED_MS = 3 * 24 * 60 * 60 * 1000

function browserCandidates(env = process.env) {
    const explicit = String(env.DSH_QQ_BROWSER ?? '').trim()
    if (explicit !== '') return [explicit]
    if (process.platform === 'win32') {
        const pf = env.ProgramFiles ?? 'C:\\Program Files'
        const pf86 = env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'
        const local = env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local')
        return [
            path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
            path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
            path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
            path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
            path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
            path.join(local, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        ]
    }
    if (process.platform === 'darwin') {
        return [
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
            '/Applications/Chromium.app/Contents/MacOS/Chromium',
        ]
    }
    return [
        '/usr/bin/google-chrome',
        '/usr/bin/google-chrome-stable',
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/usr/bin/microsoft-edge',
        '/snap/bin/chromium',
    ]
}

function fromPath(names, env) {
    const dirs = String(env.PATH ?? env.Path ?? '').split(path.delimiter).filter(Boolean)
    for (const name of names) {
        for (const dir of dirs) {
            const full = path.join(dir, name)
            if (existsSync(full)) return full
        }
    }
    return null
}

/** 找本机可用的 Chrome / Edge；找不到返回 null（调用方回退到纯文字发送）。 */
export function resolveBrowserPath(env = process.env) {
    for (const candidate of browserCandidates(env)) {
        if (candidate && existsSync(candidate)) return candidate
    }
    if (process.platform === 'win32') return fromPath(['chrome.exe', 'msedge.exe', 'chromium.exe'], env)
    return fromPath(['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'], env)
}

async function resolveWebSocket() {
    if (typeof globalThis.WebSocket === 'function') return globalThis.WebSocket
    const mod = await import('ws')
    return mod.default ?? mod.WebSocket
}

export class CdpConnection {
    constructor(socket) {
        this.socket = socket
        this.seq = 0
        this.pending = new Map()
        this.waiters = []
    }

    static async connect(url, timeoutMs = 10000) {
        const WebSocketImpl = await resolveWebSocket()
        const socket = new WebSocketImpl(url)
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('连接浏览器调试端口超时')), timeoutMs)
            socket.addEventListener('open', () => { clearTimeout(timer); resolve() }, { once: true })
            socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('连接浏览器调试端口失败')) }, { once: true })
        })
        const conn = new CdpConnection(socket)
        socket.addEventListener('message', event => conn.receive(event?.data))
        socket.addEventListener('close', () => conn.failAll(new Error('浏览器调试连接已断开')))
        return conn
    }

    receive(raw) {
        let text = raw
        if (typeof raw !== 'string') {
            if (Buffer.isBuffer(raw)) text = raw.toString('utf8')
            else if (Array.isArray(raw)) text = Buffer.concat(raw).toString('utf8')
            else text = String(raw ?? '')
        }
        let message
        try { message = JSON.parse(text) } catch { return }
        if (message.id !== undefined) {
            const pending = this.pending.get(message.id)
            if (pending === undefined) return
            this.pending.delete(message.id)
            if (message.error) pending.reject(new Error(String(message.error.message ?? 'CDP 调用失败')))
            else pending.resolve(message.result ?? {})
            return
        }
        if (message.method !== undefined) {
            for (const waiter of [...this.waiters]) {
                if (waiter.method !== message.method) continue
                if (waiter.sessionId !== undefined && waiter.sessionId !== message.sessionId) continue
                const index = this.waiters.indexOf(waiter)
                if (index >= 0) this.waiters.splice(index, 1)
                clearTimeout(waiter.timer)
                waiter.resolve(message.params ?? {})
            }
        }
    }

    send(method, params = {}, sessionId = undefined) {
        const id = ++this.seq
        const payload = { id, method, params }
        if (sessionId !== undefined) payload.sessionId = sessionId
        return new Promise((resolve, reject) => {
            this.pending.set(id, { resolve, reject })
            try { this.socket.send(JSON.stringify(payload)) }
            catch (error) { this.pending.delete(id); reject(error) }
        })
    }

    waitFor(method, { sessionId, timeoutMs = 15000 } = {}) {
        return new Promise((resolve, reject) => {
            const waiter = { method, sessionId, resolve, timer: null }
            waiter.timer = setTimeout(() => {
                const index = this.waiters.indexOf(waiter)
                if (index >= 0) this.waiters.splice(index, 1)
                reject(new Error(`等待浏览器事件 ${method} 超时`))
            }, timeoutMs)
            this.waiters.push(waiter)
        })
    }

    failAll(error) {
        for (const pending of this.pending.values()) pending.reject(error)
        this.pending.clear()
        for (const waiter of this.waiters) { clearTimeout(waiter.timer); waiter.reject(error) }
        this.waiters = []
    }

    close() {
        try { this.socket.close() } catch { /* ignore */ }
    }
}

export async function launchBrowser(browser, timeoutMs) {
    const profileDir = await mkdtemp(path.join(os.tmpdir(), 'dsh-qq-chrome-'))
    const args = [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-extensions',
        '--disable-background-networking',
        '--disable-sync',
        '--metrics-recording-only',
        '--mute-audio',
        '--remote-debugging-port=0',
        `--user-data-dir=${profileDir}`,
        'about:blank',
    ]
    const child = spawn(browser, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
    let stderr = ''
    const wsUrl = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('启动无头浏览器超时')), timeoutMs)
        child.stderr.on('data', chunk => {
            stderr += String(chunk)
            const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/)
            if (match) { clearTimeout(timer); resolve(match[1]) }
        })
        child.once('error', error => { clearTimeout(timer); reject(error) })
        child.once('exit', code => {
            clearTimeout(timer)
            reject(new Error(`浏览器提前退出（code=${code}）${stderr.trim().slice(0, 200)}`))
        })
    })
    return { child, profileDir, wsUrl }
}

export async function removeDirWithRetry(dir) {
    if (!dir) return
    for (let attempt = 0; attempt < 6; attempt += 1) {
        try { await rm(dir, { recursive: true, force: true }); return }
        catch { await new Promise(resolve => setTimeout(resolve, 150)) }
    }
}

export async function pruneOldRenders(dir) {
    let entries
    try { entries = await readdir(dir, { withFileTypes: true }) } catch { return }
    const now = Date.now()
    for (const entry of entries) {
        if (!entry.isDirectory() || !entry.name.startsWith('md-')) continue
        const full = path.join(dir, entry.name)
        try {
            const info = await stat(full)
            if (now - info.mtimeMs > KEEP_RENDERED_MS) await rm(full, { recursive: true, force: true })
        } catch { /* ignore */ }
    }
}
