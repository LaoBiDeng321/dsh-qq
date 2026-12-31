import fs from 'node:fs'
import path from 'node:path'
import { formatLocalTime } from './schedule.mjs'
import { describe, log } from '../log.mjs'
import { with_chat_header } from '../chat/chat_header.mjs'

export const RANDOM_WAKE_FILE = 'random-wakes.json'

export const DEFAULT_RANDOM_WAKE = {
    enabled: true,
    private: true,
    group: false,
    meanMinutes: 300,
    minMinutes: 120,
    maxMinutes: 480,
    dailyMax: 2,
    tickSeconds: 60,
}

export function localDayKey(ms) {
    const d = new Date(ms)
    const pad = n => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function randomWakeConfig(knobs = {}) {
    const raw = knobs.randomWake !== null && typeof knobs.randomWake === 'object' ? knobs.randomWake : {}
    return { ...DEFAULT_RANDOM_WAKE, ...raw }
}

/** 指数分布抽下一次随机唤醒间隔，再夹在 [minMinutes, maxMinutes] 之间。 */
export function sampleWakeDelayMs(cfg = {}, rand = Math.random) {
    const meanMinutes = Math.max(1, Number(cfg.meanMinutes ?? DEFAULT_RANDOM_WAKE.meanMinutes))
    const minMs = Math.max(0, Number(cfg.minMinutes ?? DEFAULT_RANDOM_WAKE.minMinutes)) * 60_000
    const maxMs = Math.max(minMs, Number(cfg.maxMinutes ?? DEFAULT_RANDOM_WAKE.maxMinutes) * 60_000)
    const u = Math.min(0.999999, Math.max(0, Number(rand()) || 0))
    const sampled = -Math.log(1 - u) * meanMinutes * 60_000
    return Math.round(Math.min(maxMs, Math.max(minMs, sampled)))
}

/** 模型用这些标记表示「这次选择沉默」；空回复也算沉默。 */
export function isSilentReply(text) {
    const raw = String(text ?? '').trim()
    if (raw === '') return true
    if (/^(silent|none|null|…|\.\.\.)$/i.test(raw)) return true
    const stripped = raw
        .replace(/\[SILENT\]/gi, '')
        .replace(/<silent\s*\/?>/gi, '')
        .replace(/【静默】|\[静默\]|（静默）|\(静默\)/g, '')
        .trim()
    return stripped === ''
}

export function buildRandomWakePrompt({ now = Date.now(), type = 'private' } = {}) {
    const where = type === 'group' ? '群里' : '对方'
    return [
        '【随机静默唤醒】',
        `现在是 ${formatLocalTime(now)}。这不是${where}刚发来的新消息，而是系统给你的一次主动醒来的空档。`,
        '趁这会儿先安静地整理一下自己的笔记（比如 notes.md）：翻翻最近的记录，把过时的、没用的清掉，把今天值得留的事补上；没什么可改的就别动。整理笔记时可以用读写文件的工具，但不要发消息、发图片或发文件。',
        '整理完再想想，有没有你自己真正感兴趣、想和对方聊的东西——可以是最近聊过的事、笔记里的某个念头，或者你单纯好奇的话题。有就顺着它自然地开口，像平时聊天那样，别为了说话硬找话题。',
        '- 想聊：只输出要发送的消息本身，简短、自然，像真人随口冒个泡；不要加解释。',
        '- 不想聊：只输出 [SILENT]，不要输出任何其它内容。',
        '- 不要提到“随机唤醒”“系统提示”这些词。最后发出去的必须是纯文字，不要用工具发图片或文件。',
    ].join('\n')
}

function normalizeRef(ref) {
    if (ref === null || typeof ref !== 'object') return null
    const type = ref.type === 'group' || ref.type === 'private' ? ref.type : ''
    const id = String(ref.id ?? '').trim()
    if (type === '' || id === '') return null
    return { type, id, name: String(ref.name ?? '') }
}

function refKey(ref) {
    return `${ref.type}:${ref.id}`
}

export class RandomWakeScheduler {
    constructor({ stateDir, getKnobs, wake, isQuiet = () => false, resolveRef = null, now = () => Date.now(), rand = Math.random, setIntervalFn = setInterval, clearIntervalFn = clearInterval, logFn = log }) {
        if (typeof stateDir !== 'string' || stateDir === '') throw new TypeError('stateDir is required')
        if (typeof getKnobs !== 'function') throw new TypeError('getKnobs is required')
        if (typeof wake !== 'function') throw new TypeError('wake handler is required')
        this.file = path.join(stateDir, RANDOM_WAKE_FILE)
        this.getKnobs = getKnobs
        this.wake = wake
        this.isQuiet = isQuiet
        this.resolveRef = typeof resolveRef === 'function' ? resolveRef : null
        this.now = now
        this.rand = rand
        this.setIntervalFn = setIntervalFn
        this.clearIntervalFn = clearIntervalFn
        this.logFn = logFn
        this.state = { version: 1, chats: {} }
        this.active = false
        this.timer = null
        this.inFlight = new Set()
        this.loaded = false
    }

    load() {
        try {
            const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'))
            const chats = parsed?.chats !== null && typeof parsed?.chats === 'object' ? parsed.chats : {}
            this.state = { version: 1, chats: {} }
            for (const [key, item] of Object.entries(chats)) {
                if (item === null || typeof item !== 'object') continue
                const ref = normalizeRef(item.ref ?? { type: item.type, id: item.id })
                if (ref === null || refKey(ref) !== key) continue
                const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0)
                this.state.chats[key] = {
                    ref,
                    lastActivityAt: num(item.lastActivityAt),
                    nextAt: num(item.nextAt),
                    day: typeof item.day === 'string' ? item.day : localDayKey(this.now()),
                    attemptsToday: Math.max(0, Math.trunc(num(item.attemptsToday))),
                    lastWakeAt: num(item.lastWakeAt),
                    lastSentAt: num(item.lastSentAt),
                }
            }
            this.logFn('random-wake: 已载入', Object.keys(this.state.chats).length, '个聊天')
        }
        catch (error) {
            if (error?.code !== 'ENOENT') this.logFn('random-wake: 读取状态失败', describe(error))
            this.state = { version: 1, chats: {} }
        }
    }

    save() {
        const payload = JSON.stringify({ version: 1, chats: this.state.chats }, null, 2)
        try {
            fs.mkdirSync(path.dirname(this.file), { recursive: true })
            const tmp = `${this.file}.tmp`
            fs.writeFileSync(tmp, payload)
            fs.renameSync(tmp, this.file)
        }
        catch {
            try { fs.writeFileSync(this.file, payload) }
            catch (fallbackError) { this.logFn('random-wake: 保存状态失败', describe(fallbackError)) }
        }
    }

    targets(knobs = this.getKnobs()) {
        const cfg = randomWakeConfig(knobs)
        if (cfg.enabled !== true) return []
        const list = []
        if (cfg.private !== false) {
            for (const id of knobs.access?.owners ?? []) list.push({ type: 'private', id: String(id), name: '' })
        }
        if (cfg.group === true) {
            for (const id of knobs.access?.groups ?? []) list.push({ type: 'group', id: String(id), name: '' })
        }
        return list.map(normalizeRef).filter(Boolean)
    }

    entryFor(ref, now = this.now()) {
        const key = refKey(ref)
        let item = this.state.chats[key]
        if (item === undefined) {
            item = {
                ref,
                lastActivityAt: now,
                nextAt: now + sampleWakeDelayMs(randomWakeConfig(this.getKnobs(ref)), this.rand),
                day: localDayKey(now),
                attemptsToday: 0,
                lastWakeAt: 0,
                lastSentAt: 0,
            }
            this.state.chats[key] = item
        }
        return item
    }

    /** 收到真实消息或发出回复后调用：从此刻重新抽下一次随机唤醒。 */
    noteActivity(ref, at = this.now()) {
        const target = normalizeRef(ref)
        if (target === null) return
        const baseKnobs = this.getKnobs()
        const knobs = this.getKnobs(target)
        const cfg = randomWakeConfig(knobs)
        if (cfg.enabled !== true) return
        if (!this.targets(baseKnobs).some(item => refKey(item) === refKey(target))) return
        const item = this.entryFor(target, at)
        item.ref = target
        item.lastActivityAt = at
        const today = localDayKey(at)
        if (item.day !== today) { item.day = today; item.attemptsToday = 0 }
        item.nextAt = at + sampleWakeDelayMs(cfg, this.rand)
        this.save()
    }

    start() {
        this.active = true
        if (!this.loaded) { this.loaded = true; this.load() }
        const now = this.now()
        const baseKnobs = this.getKnobs()
        const baseCfg = randomWakeConfig(baseKnobs)
        let changed = false
        for (const ref of this.targets(baseKnobs)) {
            const cfg = randomWakeConfig(this.getKnobs(ref))
            if (cfg.enabled !== true) continue
            const key = refKey(ref)
            const existing = this.state.chats[key]
            if (existing === undefined) { this.entryFor(ref, now); changed = true; continue }
            existing.ref = ref
            const today = localDayKey(now)
            if (existing.day !== today) { existing.day = today; existing.attemptsToday = 0; changed = true }
            if (!(existing.nextAt > now)) { existing.nextAt = now + sampleWakeDelayMs(cfg, this.rand); changed = true }
            if (!(existing.lastActivityAt > 0)) { existing.lastActivityAt = now; changed = true }
        }
        if (changed) this.save()
        if (this.timer !== null) return
        const ms = Math.max(1000, Number(baseCfg.tickSeconds ?? DEFAULT_RANDOM_WAKE.tickSeconds) * 1000)
        this.timer = this.setIntervalFn(() => this.tick(), ms)
    }

    stop() {
        this.active = false
        if (this.timer !== null) { this.clearIntervalFn(this.timer); this.timer = null }
    }

    dispose() {
        this.stop()
        this.inFlight.clear()
    }

    tick() {
        if (!this.active) return
        try {
            const now = this.now()
            const baseKnobs = this.getKnobs()
            if (randomWakeConfig(baseKnobs).enabled !== true) return
            let changed = false
            for (const ref of this.targets(baseKnobs)) {
                const cfg = randomWakeConfig(this.getKnobs(ref))
                if (cfg.enabled !== true) continue
                if (this.isQuiet(ref)) continue
                const key = refKey(ref)
                const item = this.entryFor(ref, now)
                const today = localDayKey(now)
                if (item.day !== today) { item.day = today; item.attemptsToday = 0; changed = true }
                if (item.attemptsToday >= cfg.dailyMax) continue
                if (now < item.nextAt || this.inFlight.has(key)) continue
                // 到点：先记账再异步唤醒，防止同一拍重复触发。
                item.attemptsToday += 1
                item.lastWakeAt = now
                item.nextAt = now + sampleWakeDelayMs(cfg, this.rand)
                changed = true
                this.inFlight.add(key)
                this.logFn('random-wake: 唤醒', ref.type, ref.id, `今日第 ${item.attemptsToday}/${cfg.dailyMax} 次`)
                void Promise.resolve()
                    .then(async () => {
                        const wakeRef = this.resolveRef === null ? ref : await this.resolveRef(ref)
                        const base = buildRandomWakePrompt({ now, type: ref.type })
                        const promptInjection = this.getKnobs(wakeRef)?.promptInjection
                        return this.wake(wakeRef, with_chat_header(wakeRef, base, now, promptInjection), { ...item })
                    })
                    .then(result => {
                        if (result?.sent === true) {
                            item.lastSentAt = this.now()
                            this.logFn('random-wake: 已发送', ref.type, ref.id)
                        }
                        else this.logFn('random-wake: 静默', ref.type, ref.id)
                    })
                    .catch(error => this.logFn('random-wake: 唤醒失败', ref.type, ref.id, describe(error)))
                    .finally(() => {
                        this.inFlight.delete(key)
                        const endNow = this.now()
                        const anchor = Math.max(item.lastActivityAt, endNow)
                        item.nextAt = anchor + sampleWakeDelayMs(randomWakeConfig(this.getKnobs(ref)), this.rand)
                        this.save()
                    })
            }
            if (changed) this.save()
        }
        catch (error) { this.logFn('random-wake: tick 失败', describe(error)) }
    }
}
