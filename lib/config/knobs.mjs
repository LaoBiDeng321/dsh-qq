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
    access: { owners: [], guests: [], groups: [], triggerNames: [] },
    quietHours: { enabled: true, start: '00:00', end: '06:30' },
    delays: { enabled: true, minSeconds: 16, maxSeconds: 40, typingDelayMs: true },
    context: { defaultDepth: 20 },
    reply: { chunkChars: 1200, maxBubbles: 5, ackAfterMs: 60000, plainMarkdown: true, turnTimeoutMs: 0 },
    render: { theme: 'light', width: 820, maxPageHeight: 1100, fontSize: 24, paginate: true, paginateMode: 'strict' },
    wake: { chance: 1, awakeMs: 0, tickMs: 15000, groupAwakeMs: 120000, groupTriggerMs: 60000, privateGapMs: 15000, inputStatusTtlMs: 10000, stickerHintAfter: 5, defaultGroup: '', on: [], log: [], cooldownMs: 30000, sleep: { enabled: true, bedBeforeMinutes: 5, wakeAfterMinutes: 1, group: true, guests: true } },
    randomWake: { enabled: true, private: true, group: false, meanMinutes: 300, minMinutes: 120, maxMinutes: 480, dailyMax: 2, tickSeconds: 60 },
    // 自动换窗口交接阈值。两项任一“严格超过”就在本轮回复结束后触发旧窗口整理 + 新窗口接替：
    // - contextPercent：上下文占用百分比阈值，默认 70。上下文里有一部分不参与上下文压缩，
    //   不能等占用贴近窗口上限才处理，默认提前留出约 30% 的余量给未压缩内容和整理回合。
    // - packageMb：模型请求体峰值上限（MiB），默认 7，按真正出站请求 body 的 UTF-8 字节数计，
    //   不是会话文件大小。默认值比本地 8 MiB 硬上限低 1 MiB，预留空间防止交接前被网关拒绝。
    //   字段名沿用早期“会话包体”需求，为兼容旧配置不改名；定义见 lib/chat/handover.mjs 与 request_size.mjs。
    handover: { enabled: true, contextPercent: 70, packageMb: 7 },
    promptInjection: { time: true, chatType: true, identity: true },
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
    const raw_wake = raw.wake !== null && typeof raw.wake === 'object' ? raw.wake : {}
    const raw_sleep = raw_wake.sleep !== null && typeof raw_wake.sleep === 'object' ? raw_wake.sleep : {}
    const knobs = {
        ...DEFAULTS,
        ...raw,
        onebot: { ...DEFAULTS.onebot, ...(raw.onebot ?? {}) },
        access: { ...DEFAULTS.access, ...(raw.access ?? {}) },
        quietHours: { ...DEFAULTS.quietHours, ...(raw.quietHours ?? {}) },
        delays: { ...DEFAULTS.delays, ...(raw.delays ?? {}) },
        context: { ...DEFAULTS.context, ...(raw.context ?? {}) },
        reply: { ...DEFAULTS.reply, ...(raw.reply ?? {}) },
        render: { ...DEFAULTS.render, ...(raw.render ?? {}) },
        wake: {
            ...DEFAULTS.wake,
            ...raw_wake,
            sleep: { ...DEFAULTS.wake.sleep, ...raw_sleep },
        },
        randomWake: { ...DEFAULTS.randomWake, ...(raw.randomWake ?? {}) },
        handover: { ...DEFAULTS.handover, ...(raw.handover ?? {}) },
        promptInjection: { ...DEFAULTS.promptInjection, ...(raw.promptInjection ?? {}) },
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


/** 工作区级覆盖文件名：放在聊天工作区根目录；没有就用公共配置。 */
export const WORKSPACE_CONFIG_FILE = 'dsh-qq.json'

/** 允许工作区覆盖的配置段；onebot/persona/workspaceRoot/personasRoot/stickers 等保持公共配置。 */
const WORKSPACE_OVERRIDE_KEYS = ['access', 'quietHours', 'delays', 'context', 'reply', 'render', 'wake', 'randomWake', 'handover', 'promptInjection']

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function mergeObjects(base, override) {
    if (!isPlainObject(override)) return base
    const out = isPlainObject(base) ? { ...base } : {}
    for (const [key, value] of Object.entries(override)) {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
        if (isPlainObject(value) && isPlainObject(out[key])) out[key] = mergeObjects(out[key], value)
        else out[key] = value
    }
    return out
}

/** 把工作区配置覆盖到公共配置上（只覆盖白名单配置段，未写的字段沿用公共值）。 */
export function applyWorkspaceOverrides(base, raw) {
    if (!isPlainObject(raw)) return base
    let next = base
    for (const key of WORKSPACE_OVERRIDE_KEYS) {
        if (!Object.hasOwn(raw, key)) continue
        if (next === base) next = { ...base }
        next[key] = mergeObjects(base[key], raw[key])
    }
    return next
}

/** 读取工作区里的 dsh-qq.json；文件不存在或解析失败时回退到公共配置。 */
export function loadWorkspaceKnobs(base, workspaceDir) {
    if (typeof workspaceDir !== 'string' || workspaceDir === '') return base
    let raw
    try { raw = JSON.parse(readFileSync(path.join(workspaceDir, WORKSPACE_CONFIG_FILE), 'utf8')) }
    catch { return base }
    return applyWorkspaceOverrides(base, raw)
}
