import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { describe, log } from '../log.mjs'
import { with_chat_header } from '../chat/chat_header.mjs'

export const WAKE_FILE = 'scheduled-wakes.json'
export const MAX_NOTE_CHARS = 4000
/** 单次定时器最多等 60 秒就醒来按当前时间重新核对任务；更远的未来同样支持。 */
export const MAX_TIMER_WAIT_MS = 60_000

export function formatLocalTime(ms) {
    const date = new Date(ms)
    const pad = value => String(value).padStart(2, '0')
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function localTimeZone() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'local' }
    catch { return 'local' }
}

function fail(note) {
    return { ok: false, note }
}

function normalizeRef(ref) {
    if (ref === null || typeof ref !== 'object') return null
    const type = ref.type === 'group' || ref.type === 'private' ? ref.type : ''
    const id = String(ref.id ?? '').trim()
    if (type === '' || id === '') return null
    return { type, id, name: String(ref.name ?? '') }
}

/**
 * 两种二选一的填写方式：
 * - after_seconds：多少秒之后（模型自己把间隔换算成总秒数）；
 * - year/month/day/hour/minute（second 可选，默认 0）：按本机时区的墙上时间。
 * 返回 { ok:true, scheduledAt, delayMs, text } 或 { ok:false, note }。
 */
export function parseScheduleArgs(raw, nowMs = Date.now()) {
    const args = raw !== null && typeof raw === 'object' ? raw : {}
    const hasAfter = args.after_seconds !== undefined && args.after_seconds !== null && args.after_seconds !== ''
    const absoluteKeys = ['year', 'month', 'day', 'hour', 'minute', 'second']
    const hasAbsolute = absoluteKeys.some(key => args[key] !== undefined && args[key] !== null && args[key] !== '')

    if (hasAfter && hasAbsolute) {
        return fail('after_seconds 和 year/month/day/hour/minute/second 只能填一种')
    }
    if (!hasAfter && !hasAbsolute) {
        return fail('请填 after_seconds（多少秒后），或填 year、month、day、hour、minute（second 可选，默认 0）')
    }

    let text = ''
    if (args.text !== undefined && args.text !== null) {
        if (typeof args.text !== 'string') return fail('text 必须是字符串')
        text = args.text.trim()
        if (text.length > MAX_NOTE_CHARS) return fail(`text 太长（最多 ${MAX_NOTE_CHARS} 个字）`)
    }

    if (hasAfter) {
        const seconds = Number(args.after_seconds)
        if (!Number.isFinite(seconds) || seconds <= 0) return fail('after_seconds 必须是大于 0 的秒数')
        const delayMs = Math.round(seconds * 1000)
        if (delayMs <= 0) return fail('after_seconds 太小，至少 0.001 秒')
        const scheduledAt = nowMs + delayMs
        if (!Number.isFinite(scheduledAt) || scheduledAt > 8.64e15) return fail('after_seconds 太大，超出可表示的时间范围')
        return { ok: true, scheduledAt, delayMs, text }
    }

    const integer = (key, min, max, optional = false) => {
        if (optional && (args[key] === undefined || args[key] === null || args[key] === '')) {
            return { ok: true, value: 0 }
        }
        if (args[key] === undefined || args[key] === null || args[key] === '') {
            return fail(`具体时间缺少 ${key}`)
        }
        const value = Number(args[key])
        if (!Number.isInteger(value)) return fail(`${key} 必须是整数`)
        if (value < min || value > max) return fail(`${key} 超出范围（${min}-${max}）`)
        return { ok: true, value }
    }

    const year = integer('year', 1970, 9999)
    if (!year.ok) return year
    const month = integer('month', 1, 12)
    if (!month.ok) return month
    const day = integer('day', 1, 31)
    if (!day.ok) return day
    const hour = integer('hour', 0, 23)
    if (!hour.ok) return hour
    const minute = integer('minute', 0, 59)
    if (!minute.ok) return minute
    const second = integer('second', 0, 59, true)
    if (!second.ok) return second

    // 按本机时区解释墙上时间；构造函数会自动进位，所以用各字段回读校验 2 月 30 日、
    // 夏令时跳过的时刻这类不存在的本地时间。
    const date = new Date(year.value, month.value - 1, day.value, hour.value, minute.value, second.value, 0)
    if (
        date.getFullYear() !== year.value
        || date.getMonth() !== month.value - 1
        || date.getDate() !== day.value
        || date.getHours() !== hour.value
        || date.getMinutes() !== minute.value
        || date.getSeconds() !== second.value
    ) {
        return fail('这个日期/时间不存在，请检查（例如 2 月 30 日或本地夏令时跳过的时间）')
    }
    const scheduledAt = date.getTime()
    if (!Number.isFinite(scheduledAt)) return fail('这个日期/时间无法表示')
    if (scheduledAt <= nowMs) return fail('这个时间已经过去，请填未来时间，或改用 after_seconds')
    return { ok: true, scheduledAt, delayMs: scheduledAt - nowMs, text }
}

export function wakePrompt(text = '') {
    const note = String(text ?? '').trim()
    return note === '' ? '这条定时消息唤醒了你。' : `这条定时消息唤醒了你。\n备注：${note}`
}

/**
 * 单个插件实例的定时唤醒队列。
 * - 工具调用只做同步登记后立即返回；setTimeout 到点后异步调用 wake()，不阻塞工具和 QQ 回合。
 * - 任务写在 stateDir/scheduled-wakes.json，插件热重载/宿主重启后仍存在；重启后已过点的任务会补唤醒。
 * - 唤醒失败只记日志，不影响插件或其它定时任务。
 */
export class WakeScheduler {
    constructor({ stateDir, wake, now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout, maxWaitMs = MAX_TIMER_WAIT_MS, resolveRef = null, getKnobs = null, logFn = log }) {
        if (typeof stateDir !== 'string' || stateDir === '') throw new TypeError('stateDir is required')
        if (typeof wake !== 'function') throw new TypeError('wake handler is required')
        this.file = path.join(stateDir, WAKE_FILE)
        this.wake = wake
        this.now = now
        this.setTimer = setTimer
        this.clearTimer = clearTimer
        this.maxWaitMs = Math.max(1000, Number(maxWaitMs) || MAX_TIMER_WAIT_MS)
        this.resolveRef = typeof resolveRef === 'function' ? resolveRef : null
        this.getKnobs = typeof getKnobs === 'function' ? getKnobs : null
        this.logFn = logFn
        this.tasks = new Map()
        this.timer = null
        this.active = false
        this.loaded = false
    }

    /** 连接就绪后调用；重复调用只会重新安排计时器，不会重复读文件。 */
    start() {
        this.active = true
        if (!this.loaded) {
            this.loaded = true
            this.load()
        }
        this.arm()
    }

    stop() {
        this.active = false
        if (this.timer !== null) {
            this.clearTimer(this.timer)
            this.timer = null
        }
    }

    /** 插件卸载：只停内存里的计时器，保留任务文件，等下次启动继续。 */
    dispose() {
        this.stop()
        this.tasks.clear()
    }

    load() {
        let raw
        try {
            raw = fs.readFileSync(this.file, 'utf8')
        }
        catch (error) {
            if (error?.code !== 'ENOENT') this.logFn('wake: 读取状态失败', describe(error))
            return
        }
        try {
            const parsed = JSON.parse(raw)
            const list = Array.isArray(parsed?.tasks) ? parsed.tasks : []
            for (const item of list) {
                if (item === null || typeof item !== 'object') continue
                const ref = normalizeRef(item.ref)
                const scheduledAt = Number(item.scheduledAt)
                if (ref === null || !Number.isFinite(scheduledAt) || scheduledAt <= 0) continue
                const id = typeof item.id === 'string' && item.id !== '' ? item.id : randomUUID()
                const createdAt = Number(item.createdAt)
                this.tasks.set(id, {
                    id,
                    ref,
                    text: typeof item.text === 'string' ? item.text.slice(0, MAX_NOTE_CHARS) : '',
                    scheduledAt,
                    createdAt: Number.isFinite(createdAt) ? createdAt : Date.now(),
                })
            }
            this.logFn('wake: 已载入', this.tasks.size, '条定时')
        }
        catch (error) {
            this.logFn('wake: 状态文件损坏，忽略', describe(error))
        }
    }

    save() {
        const payload = JSON.stringify({
            version: 1,
            tasks: [...this.tasks.values()].sort((a, b) => a.scheduledAt - b.scheduledAt),
        }, null, 2)
        try {
            fs.mkdirSync(path.dirname(this.file), { recursive: true })
            const tmp = `${this.file}.tmp`
            fs.writeFileSync(tmp, payload)
            fs.renameSync(tmp, this.file)
        }
        catch (error) {
            // Windows 上目标文件被占用时 rename 可能失败，退回直接覆盖，至少不静默丢任务。
            try { fs.writeFileSync(this.file, payload) }
            catch (fallbackError) { this.logFn('wake: 保存状态失败', describe(fallbackError), describe(error)) }
        }
    }

    schedule(raw, ref) {
        const now = this.now()
        const parsed = parseScheduleArgs(raw, now)
        if (!parsed.ok) return parsed
        const target = normalizeRef(ref)
        if (target === null) return fail('无法确定要唤醒的 QQ 聊天')
        const task = {
            id: randomUUID(),
            ref: target,
            text: parsed.text,
            scheduledAt: parsed.scheduledAt,
            createdAt: now,
        }
        this.tasks.set(task.id, task)
        this.save()
        this.logFn('wake: 已安排', task.id, task.ref.type, task.ref.id, formatLocalTime(task.scheduledAt), task.text === '' ? '' : `备注=${JSON.stringify(task.text.slice(0, 40))}`)
        if (this.active) this.arm()
        return {
            ok: true,
            task,
            scheduledAtLocal: formatLocalTime(task.scheduledAt),
            timezone: localTimeZone(),
            delaySeconds: Math.max(0, Math.ceil((task.scheduledAt - now) / 1000)),
        }
    }

    arm() {
        if (!this.active) return
        if (this.timer !== null) {
            this.clearTimer(this.timer)
            this.timer = null
        }
        if (this.tasks.size === 0) return
        let next = null
        for (const task of this.tasks.values()) {
            if (next === null || task.scheduledAt < next.scheduledAt) next = task
        }
        if (next === null) return
        const wait = Math.min(Math.max(0, next.scheduledAt - this.now()), this.maxWaitMs)
        this.timer = this.setTimer(() => {
            this.timer = null
            this.tick()
        }, wait)
    }

    tick() {
        if (!this.active) return
        const now = this.now()
        const due = [...this.tasks.values()]
            .filter(task => task.scheduledAt <= now)
            .sort((a, b) => a.scheduledAt - b.scheduledAt)
        if (due.length === 0) {
            this.arm()
            return
        }
        for (const task of due) this.tasks.delete(task.id)
        this.save()
        this.arm()
        for (const task of due) {
            this.logFn('wake: 触发', task.id, task.ref.type, task.ref.id, formatLocalTime(task.scheduledAt))
            // 用微任务异步启动唤醒：tick 不等待 Agent 回合，工具调用方早已返回。
            void Promise.resolve()
                .then(async () => {
                    const ref = this.resolveRef === null ? task.ref : await this.resolveRef(task.ref)
                    const promptInjection = this.getKnobs === null ? null : this.getKnobs(ref)?.promptInjection
                    const prompt = with_chat_header(ref, wakePrompt(task.text), now, promptInjection)
                    return this.wake(ref, prompt, task)
                })
                .then(() => this.logFn('wake: 处理完成', task.id))
                .catch(error => this.logFn('wake: 唤醒失败', task.id, describe(error)))
        }
    }
}
