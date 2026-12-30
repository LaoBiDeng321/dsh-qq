import { appendFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'

let logFile = null

export function setLogDir(dir) {
    if (!dir) return
    try {
        mkdirSync(dir, { recursive: true })
        const day = new Date().toISOString().slice(0, 10)
        logFile = path.join(dir, `host-${day}.log`)
    }
    catch { logFile = null }
}

export function log(...parts) {
    const text = parts.map(part => (typeof part === 'string' ? part : JSON.stringify(part))).join(' ')
    const line = `${new Date().toISOString()} ${text}`
    try { console.log('[dsh-qq]', text) } catch { /* ignore */ }
    if (logFile !== null) {
        try { appendFileSync(logFile, line + '\n') } catch { /* ignore */ }
    }
}

export function describe(error) {
    if (error === null || error === undefined) return String(error)
    const message = typeof error === 'object' && 'message' in error ? error.message : String(error)
    return String(message).replace(/\s+/g, ' ').slice(0, 400)
}
