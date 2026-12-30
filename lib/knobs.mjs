import { readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'

/**
 * 人设目录名：一个 QQ 号一套人设，两套人设不能共用工作区。
 * 优先取配置里的 `persona`；否则从 `session.id` 派生（例如 qq-demo-v1 -> demo）。
 */
function personaKey(raw) {
    const explicit = String(raw?.persona ?? '').trim()
    if (explicit !== '') {
        // 允许中文目录名，只挡 Windows 非法字符
        const safe = explicit.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/^[.\s]+|[.\s]+$/g, '')
        if (safe !== '') return safe
    }
    const sessionId = String(raw?.session?.id ?? '').trim()
    const matched = sessionId.match(/^qq-([a-z0-9.]+?)(?:-v\d+)?$/i)
    if (matched !== null) return matched[1].toLowerCase()
    return 'default'
}

const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')

const DEFAULTS = {
    onebot: { url: 'ws://127.0.0.1:3001/', botUin: 0 },
    access: { owners: [], groups: [], triggerNames: [] },
    quietHours: { enabled: true, start: '00:00', end: '06:30' },
    delays: { enabled: true, minSeconds: 16, maxSeconds: 40, typingDelayMs: true },
    context: { defaultDepth: 20 },
    reply: { chunkChars: 1200, maxBubbles: 5, ackAfterMs: 60000, plainMarkdown: true },
    wake: { chance: 1, awakeMs: 0, tickMs: 15000, groupAwakeMs: 120000, groupTriggerMs: 60000, privateGapMs: 15000, stickerHintAfter: 5, defaultGroup: '', on: [], log: [], cooldownMs: 30000, sleep: { enabled: true, bedBeforeMinutes: 5, wakeAfterMinutes: 1 } },
    randomWake: { enabled: true, private: true, group: false, meanMinutes: 300, minMinutes: 120, maxMinutes: 480, dailyMax: 2, tickSeconds: 60 },
    stickers: { dir: process.env.DSH_QQ_STICKER_DIR || path.join(DSH_HOME, 'qq-stickers') },
    workspaceRoot: process.env.DSH_QQ_WORKSPACE_ROOT || path.join(DSH_HOME, 'qq-hosts'),
    personasRoot: process.env.DSH_QQ_PERSONAS_ROOT || path.join(DSH_HOME, 'personas'),
}

/**
 * SnowLuma 把每个号的 OneBot 口令存在 `snowluma-runtime/config/onebot_<uin>.json`，
 * 正向 WS 没有口令会被直接拒绝，所以这里按 bot 号把它读出来。
 */
function resolveToken(stateDir, botUin, url) {
    const file = path.join(path.resolve(stateDir, '..'), 'snowluma-runtime', 'config', `onebot_${botUin}.json`)
    let servers = []
    try {
        const parsed = JSON.parse(readFileSync(file, 'utf8'))
        servers = parsed?.networks?.wsServers ?? []
    }
    catch { return '' }
    if (!Array.isArray(servers) || servers.length === 0) return ''
    const port = (() => { try { return new URL(url).port } catch { return '' } })()
    const match = servers.find(server => String(server?.port ?? '') === String(port))
    return String((match ?? servers[0])?.accessToken ?? '')
}

export function loadKnobs(stateDir) {
    const file = path.join(stateDir, 'config.json')
    let raw = {}
    try { raw = JSON.parse(readFileSync(file, 'utf8')) } catch { raw = {} }
    const knobs = {
        ...DEFAULTS,
        ...raw,
        onebot: { ...DEFAULTS.onebot, ...(raw.onebot ?? {}) },
        access: { ...DEFAULTS.access, ...(raw.access ?? {}) },
        quietHours: { ...DEFAULTS.quietHours, ...(raw.quietHours ?? {}) },
        delays: { ...DEFAULTS.delays, ...(raw.delays ?? {}) },
        context: { ...DEFAULTS.context, ...(raw.context ?? {}) },
        reply: { ...DEFAULTS.reply, ...(raw.reply ?? {}) },
        wake: { ...DEFAULTS.wake, ...(raw.wake ?? {}) },
        randomWake: { ...DEFAULTS.randomWake, ...(raw.randomWake ?? {}) },
        stateDir,
    }
    knobs.workspaceRoot = (raw.workspaceRoot ?? DEFAULTS.workspaceRoot).replace(/\\/g, '/')
    knobs.personasRoot = (raw.personasRoot ?? DEFAULTS.personasRoot).replace(/\\/g, '/')
    knobs.persona = personaKey(raw)
    if (knobs.onebot.token === undefined || knobs.onebot.token === '') {
        knobs.onebot.token = resolveToken(stateDir, knobs.onebot.botUin, knobs.onebot.url)
    }
    return knobs
}

/** 配置改动后（面板保存）热生效：看 mtime。 */
export function watchKnobs(stateDir, onReload) {
    const file = path.join(stateDir, 'config.json')
    let stamp = ''
    const tick = () => {
        try {
            const stat = statSync(file)
            const next = `${stat.mtimeMs}:${stat.size}`
            if (stamp !== '' && next !== stamp) onReload()
            stamp = next
        }
        catch { /* ignore */ }
    }
    tick()
    const timer = setInterval(tick, 5000)
    return () => clearInterval(timer)
}
