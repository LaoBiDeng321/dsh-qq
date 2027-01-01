import fs from 'node:fs'
import path from 'node:path'
import { describe, log } from '../log.mjs'
import { with_chat_header } from '../chat/chat_header.mjs'
import { inQuietHours } from '../chat/message_rules.mjs'

export const SLEEP_WAKE_FILE = 'sleep-wakes.json'
export const SLEEP_WAKE_TICK_MS = 15_000
/** OneBot 重连或插件重载后，允许补发刚过点不久的一次作息唤醒。 */
export const SLEEP_WAKE_CATCH_UP_MS = 10 * 60_000
const HISTORY_MS = 30 * 24 * 60 * 60_000
const MINUTE_MS = 60_000

export function parse_clock(value) {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value ?? '').trim())
    if (match === null) return null
    return Number(match[1]) * 60 + Number(match[2])
}

function integer_or(value, fallback, min, max) {
    const number = Number(value)
    if (!Number.isFinite(number)) return fallback
    return Math.min(max, Math.max(min, Math.trunc(number)))
}

export function sleep_wake_config(knobs = {}) {
    const sleep = knobs?.wake?.sleep !== null && typeof knobs?.wake?.sleep === 'object' ? knobs.wake.sleep : {}
    return {
        enabled: sleep.enabled === true,
        // 群聊与访客默认也在作息唤醒范围内，可在配置里单独关掉。
        group: sleep.group !== false,
        guests: sleep.guests !== false,
        bed_before_minutes: integer_or(sleep.bedBeforeMinutes, 5, 0, 240),
        wake_after_minutes: integer_or(sleep.wakeAfterMinutes, 1, 0, 240),
    }
}

export function local_day_key(ms) {
    const date = new Date(ms)
    const pad = value => String(value).padStart(2, '0')
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function clock_text(minutes) {
    const value = ((Math.trunc(minutes) % 1440) + 1440) % 1440
    return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`
}

function local_clock_text(ms) {
    const date = new Date(ms)
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

function local_date_at(template_ms, day_offset, minutes) {
    const date = new Date(template_ms)
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + day_offset, 0, minutes, 0, 0).getTime()
}

/**
 * 一次安静时段对应两个开口点：
 * - bed：quietHours.start 之前 bedBeforeMinutes 分钟；
 * - wake：quietHours.end 之后 wakeAfterMinutes 分钟。
 * quietHours 跨午夜时，起床点落在开始日的第二天。
 */
export function sleep_wake_anchor(knobs, template_ms, day_offset = 0) {
    if (knobs?.quietHours?.enabled !== true) return null
    const start = parse_clock(knobs.quietHours.start)
    const end = parse_clock(knobs.quietHours.end)
    if (start === null || end === null || start === end) return null
    const config = sleep_wake_config(knobs)
    if (config.enabled !== true) return null
    const start_ms = local_date_at(template_ms, day_offset, start)
    const end_ms = local_date_at(template_ms, day_offset, end > start ? end : end + 1440)
    const bed_ms = start_ms - config.bed_before_minutes * MINUTE_MS
    const wake_ms = end_ms + config.wake_after_minutes * MINUTE_MS
    return {
        day_key: local_day_key(start_ms),
        start,
        end,
        start_ms,
        end_ms,
        bed_ms,
        wake_ms,
        bed_before_minutes: config.bed_before_minutes,
        wake_after_minutes: config.wake_after_minutes,
    }
}

export function build_sleep_wake_prompt({ kind, now_ms, anchor, ref }) {
    const where = ref?.type === 'group' ? '群里的大家' : '对方'
    const now_text = local_clock_text(now_ms)
    if (kind === 'bed') {
        return [
            '【作息·睡前】',
            `现在是 ${now_text}。睡眠时间是 ${clock_text(anchor.start)}，睡前提前量是 ${anchor.bed_before_minutes} 分钟，也就是 ${clock_text(anchor.start - anchor.bed_before_minutes)} 开口。`,
            `请向${where}自然地道一声晚安，提醒对方也早点休息。`,
        ].join('\n')
    }
    return [
        '【作息·起床】',
        `现在是 ${now_text}。起床时间是 ${clock_text(anchor.end)}，醒后延迟量是 ${anchor.wake_after_minutes} 分钟，也就是 ${clock_text(anchor.end + anchor.wake_after_minutes)} 开口。`,
        `请向${where}自然地问声早，开始新的一天。`,
    ].join('\n')
}

export const QUIET_MESSAGES_TITLE = '[你睡着期间收到的消息]'

function quiet_entry_lines(entries) {
    return (Array.isArray(entries) ? entries : [])
        .map(entry => typeof entry === 'string' ? entry : String(entry?.line ?? ''))
        .filter(line => line !== '')
}

function quiet_overflow_line(omitted) {
    return Number(omitted) > 0 ? [`[更早的 ${Number(omitted)} 条消息已省略]`] : []
}

/** 拼在唤醒提示正文后面的睡着期间消息块；没有消息时返回空串。 */
export function quiet_messages_block(entries, omitted = 0) {
    const lines = quiet_entry_lines(entries)
    if (lines.length === 0) return ''
    return `\n\n${QUIET_MESSAGES_TITLE}\n${[...quiet_overflow_line(omitted), ...lines].join('\n')}`
}

/** 没有作息·起床唤醒时，免打扰结束后用这段提示把积压消息当作唤醒信息发出去。 */
export function build_quiet_wake_prompt({ entries, omitted = 0 }) {
    const lines = quiet_entry_lines(entries)
    return [
        '【睡醒】免打扰已经结束，你刚睡醒。',
        '下面是你睡着期间收到的消息，请看看有没有需要回应的。',
        '',
        ...quiet_overflow_line(omitted),
        ...lines,
    ].join('\n')
}

/** 返回 now 附近已到点且还在补发窗口内的作息唤醒点。 */
export function sleep_wake_due(knobs, now_ms, catch_up_ms = SLEEP_WAKE_CATCH_UP_MS) {
    const due = []
    for (const day_offset of [-2, -1, 0, 1]) {
        const anchor = sleep_wake_anchor(knobs, now_ms, day_offset)
        if (anchor === null) continue
        for (const [kind, at] of [['bed', anchor.bed_ms], ['wake', anchor.wake_ms]]) {
            const late_ms = now_ms - at
            if (late_ms < 0 || late_ms > catch_up_ms) continue
            due.push({ kind, at, late_ms, anchor })
        }
    }
    return due.sort((left, right) => left.at - right.at)
}

/** 从睡前开口到醒后开口之间的整段时间都不应再有随机唤醒。 */
export function sleep_wake_window(knobs, now_ms) {
    for (const day_offset of [-2, -1, 0, 1]) {
        const anchor = sleep_wake_anchor(knobs, now_ms, day_offset)
        if (anchor === null) continue
        if (now_ms >= anchor.bed_ms && now_ms < anchor.wake_ms) return true
    }
    return false
}

function normalize_ref(ref) {
    if (ref === null || typeof ref !== 'object') return null
    const type = ref.type === 'group' || ref.type === 'private' ? ref.type : ''
    const id = String(ref.id ?? '').trim()
    if (type === '' || id === '') return null
    return { type, id, name: String(ref.name ?? '') }
}

function ref_key(ref) {
    return `${ref.type}:${ref.id}`
}

export class SleepWakeScheduler {
    constructor({ state_dir, get_knobs, wake, is_ready = () => true, resolve_ref = null, quiet_backlog = null, now = () => Date.now(), set_interval = setInterval, clear_interval = clearInterval, tick_ms = SLEEP_WAKE_TICK_MS, catch_up_ms = SLEEP_WAKE_CATCH_UP_MS, log_fn = log }) {
        if (typeof state_dir !== 'string' || state_dir === '') throw new TypeError('state_dir is required')
        if (typeof get_knobs !== 'function') throw new TypeError('get_knobs is required')
        if (typeof wake !== 'function') throw new TypeError('wake handler is required')
        this.file = path.join(state_dir, SLEEP_WAKE_FILE)
        this.state_dir = state_dir
        this.get_knobs = get_knobs
        this.wake = wake
        this.is_ready = is_ready
        this.resolve_ref = typeof resolve_ref === 'function' ? resolve_ref : null
        this.quiet_backlog = quiet_backlog !== null && typeof quiet_backlog === 'object' ? quiet_backlog : null
        this.now = now
        this.set_interval = set_interval
        this.clear_interval = clear_interval
        this.tick_ms = Math.max(1000, Number(tick_ms) || SLEEP_WAKE_TICK_MS)
        this.catch_up_ms = Math.max(0, Number(catch_up_ms) || 0)
        this.log_fn = log_fn
        this.state = { version: 1, sent: {} }
        this.active = false
        this.timer = null
        this.loaded = false
        this.in_flight = new Set()
    }

    load() {
        try {
            const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'))
            const sent = parsed?.sent !== null && typeof parsed?.sent === 'object' ? parsed.sent : {}
            const now = this.now()
            this.state = { version: 1, sent: {} }
            for (const [key, value] of Object.entries(sent)) {
                const at = Number(value)
                if (!Number.isFinite(at)) continue
                if (now - at > HISTORY_MS) continue
                this.state.sent[key] = at
            }
        }
        catch (error) {
            if (error?.code !== 'ENOENT') this.log_fn('sleep-wake: 读取状态失败', describe(error))
            this.state = { version: 1, sent: {} }
        }
    }

    save() {
        const payload = JSON.stringify({ version: 1, sent: this.state.sent }, null, 2)
        try {
            fs.mkdirSync(this.state_dir, { recursive: true })
            const temp = `${this.file}.tmp`
            fs.writeFileSync(temp, payload)
            fs.renameSync(temp, this.file)
        }
        catch (error) {
            try { fs.writeFileSync(this.file, payload) }
            catch (fallback_error) { this.log_fn('sleep-wake: 保存状态失败', describe(fallback_error), describe(error)) }
        }
    }

    targets(base_knobs = this.get_knobs()) {
        const config = sleep_wake_config(base_knobs)
        const owners = (base_knobs.access?.owners ?? []).map(String)
        const guests = (base_knobs.access?.guests ?? []).map(String)
        const list = []
        for (const id of owners) list.push({ type: 'private', id, name: '' })
        if (config.guests === true) {
            for (const id of guests) {
                if (owners.includes(id)) continue
                list.push({ type: 'private', id, name: '' })
            }
        }
        if (config.group === true) {
            for (const id of base_knobs.access?.groups ?? []) list.push({ type: 'group', id: String(id), name: '' })
        }
        return list.map(normalize_ref).filter(Boolean)
    }

    start() {
        this.active = true
        if (!this.loaded) {
            this.loaded = true
            this.load()
        }
        if (this.timer === null) {
            this.timer = this.set_interval(() => this.tick(), this.tick_ms)
        }
        this.tick()
    }

    stop() {
        this.active = false
        if (this.timer !== null) {
            this.clear_interval(this.timer)
            this.timer = null
        }
    }

    dispose() {
        this.stop()
        this.in_flight.clear()
    }

    suppresses_random(ref, now = this.now()) {
        const target = normalize_ref(ref)
        if (target === null) return false
        const ref_id = ref_key(target)
        for (const key of this.in_flight) {
            if (key.endsWith(`:${ref_id}`)) return true
        }
        return sleep_wake_window(this.get_knobs(target), now)
    }

    /** 房间是否仍在等着当前这次作息的「起床」开口来带走积压消息。 */
    holds_for_sleep_wake(knobs, now) {
        if (sleep_wake_config(knobs).enabled !== true) return false
        for (const day_offset of [-2, -1, 0, 1]) {
            const anchor = sleep_wake_anchor(knobs, now, day_offset)
            if (anchor === null) continue
            if (now >= anchor.start_ms && now < anchor.wake_ms) return true
        }
        return false
    }

    tick() {
        if (!this.active || !this.is_ready()) return
        try {
            const now = this.now()
            const base_knobs = this.get_knobs()
            const targets = this.targets(base_knobs)
            let changed = false
            let pruned = false
            for (const [key, at] of Object.entries(this.state.sent)) {
                if (now - at > HISTORY_MS) { delete this.state.sent[key]; pruned = true }
            }
            const queued = []
            for (const ref of targets) {
                const knobs = this.get_knobs(ref)
                if (sleep_wake_config(knobs).enabled !== true) continue
                for (const event of sleep_wake_due(knobs, now, this.catch_up_ms)) {
                    const key = `${event.kind}:${event.anchor.day_key}:${event.at}:${ref_key(ref)}`
                    if (this.state.sent[key] !== undefined || this.in_flight.has(key)) continue
                    this.state.sent[key] = now
                    this.in_flight.add(key)
                    changed = true
                    const late_note = event.late_ms > 1000 ? ` 补发延迟 ${Math.round(event.late_ms / 1000)} 秒` : ''
                    this.log_fn('sleep-wake: 唤醒', event.kind, ref.type, ref.id, local_clock_text(event.at), `now=${local_clock_text(now)}${late_note}`)
                    queued.push({ ref, event, key, now })
                }
            }
            if (changed || pruned) this.save()
            const sleep_wake_keys = new Set()
            for (const item of queued) {
                if (item.event.kind === 'wake') sleep_wake_keys.add(ref_key(item.ref))
            }
            for (const item of queued) {
                void Promise.resolve()
                    .then(async () => {
                        const wake_ref = this.resolve_ref === null ? item.ref : await this.resolve_ref(item.ref)
                        const base = build_sleep_wake_prompt({
                            kind: item.event.kind,
                            now_ms: item.now,
                            anchor: item.event.anchor,
                            ref: wake_ref,
                        })
                        let entries = []
                        let omitted = 0
                        if (item.event.kind === 'wake' && this.quiet_backlog !== null) {
                            omitted = typeof this.quiet_backlog.omitted === 'function' ? Number(this.quiet_backlog.omitted(wake_ref) ?? 0) : 0
                            entries = this.quiet_backlog.take(wake_ref) ?? []
                        }
                        const body = base + quiet_messages_block(entries, omitted)
                        const promptInjection = this.get_knobs(wake_ref)?.promptInjection
                        const imageParts = entries.flatMap(entry => Array.isArray(entry?.imageParts) ? entry.imageParts : [])
                        return this.wake(wake_ref, with_chat_header(wake_ref, body, item.now, promptInjection), { ...item.event, imageParts, quietEntries: entries.length })
                    })
                    .then(result => {
                        if (result?.sent === false) this.log_fn('sleep-wake: 静默', item.event.kind, item.ref.type, item.ref.id)
                        else this.log_fn('sleep-wake: 已发送', item.event.kind, item.ref.type, item.ref.id)
                    })
                    .catch(error => this.log_fn('sleep-wake: 唤醒失败', item.event.kind, item.ref.type, item.ref.id, describe(error)))
                    .finally(() => { this.in_flight.delete(item.key) })
            }
            if (this.quiet_backlog === null) return
            // 主动冲刷范围与作息唤醒目标一致：管理员私聊，以及按开关开启的访客私聊与群聊。
            const flush_config = sleep_wake_config(base_knobs)
            const owners = (base_knobs.access?.owners ?? []).map(String)
            const guests = (base_knobs.access?.guests ?? []).map(String)
            const groups = (base_knobs.access?.groups ?? []).map(String)
            const flushable = ref => {
                if (ref.type === 'group') return flush_config.group === true && groups.includes(String(ref.id))
                if (ref.type !== 'private') return false
                if (owners.includes(String(ref.id))) return true
                return flush_config.guests === true && guests.includes(String(ref.id))
            }
            for (const ref of this.quiet_backlog.refs()) {
                const key = ref_key(ref)
                if (sleep_wake_keys.has(key)) continue
                if (!flushable(ref)) continue
                const knobs = this.get_knobs(ref)
                if (inQuietHours(knobs, new Date(now))) continue
                if (this.holds_for_sleep_wake(knobs, now)) continue
                const omitted = typeof this.quiet_backlog.omitted === 'function' ? Number(this.quiet_backlog.omitted(ref) ?? 0) : 0
                const entries = this.quiet_backlog.take(ref)
                if (!Array.isArray(entries) || entries.length === 0) continue
                const prompt = build_quiet_wake_prompt({ entries, omitted })
                const promptInjection = knobs?.promptInjection
                const imageParts = entries.flatMap(entry => Array.isArray(entry?.imageParts) ? entry.imageParts : [])
                this.log_fn('sleep-wake: 醒来处理积压消息', ref.type, ref.id, `${entries.length} 条`)
                void Promise.resolve()
                    .then(async () => {
                        const wake_ref = this.resolve_ref === null ? ref : await this.resolve_ref(ref)
                        return this.wake(wake_ref, with_chat_header(wake_ref, prompt, now, promptInjection), { kind: 'quiet', at: now, imageParts, quietEntries: entries.length })
                    })
                    .then(result => {
                        if (result?.sent === false) this.log_fn('sleep-wake: 静默', 'quiet', ref.type, ref.id)
                        else this.log_fn('sleep-wake: 已发送', 'quiet', ref.type, ref.id)
                    })
                    .catch(error => this.log_fn('sleep-wake: 唤醒失败', 'quiet', ref.type, ref.id, describe(error)))
            }
        }
        catch (error) {
            this.log_fn('sleep-wake: tick 失败', describe(error))
        }
    }
}
