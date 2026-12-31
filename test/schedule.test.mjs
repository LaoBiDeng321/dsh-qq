import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ChatBridge } from '../lib/chat/chat.mjs'
import { WAKE_FILE, WakeScheduler, formatLocalTime, parseScheduleArgs, wakePrompt } from '../lib/wake/schedule.mjs'

const REF = { type: 'private', id: '10001', name: '测试' }

function tempDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-qq-wake-'))
}

function cleanup(dir) {
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ }
}

test('after_seconds：按秒数换算成本机未来的时间', () => {
    const now = new Date(2026, 11, 29, 12, 0, 0, 0).getTime()
    const result = parseScheduleArgs({ after_seconds: 90, text: '  喝水  ' }, now)
    assert.equal(result.ok, true)
    assert.equal(result.scheduledAt, now + 90_000)
    assert.equal(result.delayMs, 90_000)
    assert.equal(result.text, '喝水')
})

test('具体时间：按本机时区解析，秒不填默认 0', () => {
    const now = new Date(2026, 11, 29, 12, 0, 0, 0).getTime()
    const result = parseScheduleArgs({ year: 2026, month: 12, day: 30, hour: 8, minute: 5 }, now)
    assert.equal(result.ok, true)
    assert.equal(result.scheduledAt, new Date(2026, 11, 30, 8, 5, 0, 0).getTime())
    assert.equal(result.second, undefined)
    assert.equal(formatLocalTime(result.scheduledAt), '2026-12-30 08:05:00')
})

test('具体时间：秒可以单独指定', () => {
    const now = new Date(2026, 11, 29, 12, 0, 0, 0).getTime()
    const result = parseScheduleArgs({ year: 2026, month: 12, day: 30, hour: 8, minute: 5, second: 42 }, now)
    assert.equal(result.ok, true)
    assert.equal(result.scheduledAt, new Date(2026, 11, 30, 8, 5, 42, 0).getTime())
})

test('参数校验：两种方式互斥、必须填一种、时间必须有效且在将来', () => {
    const now = new Date(2026, 11, 29, 12, 0, 0, 0).getTime()
    assert.equal(parseScheduleArgs({}, now).ok, false)
    assert.equal(parseScheduleArgs({ after_seconds: 60, year: 2026, month: 12, day: 30, hour: 8, minute: 0 }, now).ok, false)
    assert.equal(parseScheduleArgs({ after_seconds: 0 }, now).ok, false)
    assert.equal(parseScheduleArgs({ after_seconds: -5 }, now).ok, false)
    assert.equal(parseScheduleArgs({ after_seconds: 0.0001 }, now).ok, false)
    assert.equal(parseScheduleArgs({ year: 2026, month: 12, day: 30, hour: 8 }, now).ok, false)
    assert.equal(parseScheduleArgs({ year: 2026, month: 2, day: 30, hour: 8, minute: 0 }, now).ok, false)
    assert.equal(parseScheduleArgs({ year: 2026, month: 12.5, day: 30, hour: 8, minute: 0 }, now).ok, false)
    assert.equal(parseScheduleArgs({ year: 2026, month: 12, day: 30, hour: 24, minute: 0 }, now).ok, false)
    assert.equal(parseScheduleArgs({ year: 2026, month: 12, day: 29, hour: 12, minute: 0 }, now).ok, false)
    assert.equal(parseScheduleArgs({ after_seconds: 60, text: 'x'.repeat(4001) }, now).ok, false)
})

test('唤醒文案包含你要的那句话和可选备注', () => {
    assert.equal(wakePrompt(''), '这条定时消息唤醒了你。')
    assert.equal(wakePrompt('   '), '这条定时消息唤醒了你。')
    assert.equal(wakePrompt('该喝水了'), '这条定时消息唤醒了你。\n备注：该喝水了')
})

test('调度器后台到点唤醒一次，并同步更新持久化文件', async () => {
    const dir = tempDir()
    let now = new Date(2026, 11, 29, 12, 0, 0, 0).getTime()
    let timerCallback = null
    let timerWait = null
    const calls = []
    const scheduler = new WakeScheduler({
        stateDir: dir,
        now: () => now,
        setTimer: (callback, wait) => {
            timerCallback = callback
            timerWait = wait
            return { callback }
        },
        clearTimer: () => {},
        wake: async (ref, prompt) => { calls.push({ ref, prompt }) },
        logFn: () => {},
    })
    try {
        scheduler.start()
        const result = scheduler.schedule({ after_seconds: 7200, text: '该喝水了' }, REF)
        assert.equal(result.ok, true)
        assert.equal(timerWait, 60_000)

        const file = path.join(dir, WAKE_FILE)
        const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
        assert.equal(saved.tasks.length, 1)
        assert.equal(saved.tasks[0].scheduledAt, now + 7_200_000)
        assert.deepEqual(saved.tasks[0].ref, REF)

        // 定时器不是调用工具时同步跑的：要先到点触发回调。
        assert.equal(calls.length, 0)
        now += 7_200_000
        timerCallback()
        await new Promise(resolve => setImmediate(resolve))
        assert.equal(calls.length, 1)
        assert.equal(calls[0].prompt, '[2026:12:29,14:00:00][私聊][10001:测试]\n这条定时消息唤醒了你。\n备注：该喝水了')
        assert.deepEqual(calls[0].ref, REF)
        assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).tasks.length, 0)
    }
    finally {
        scheduler.dispose()
        cleanup(dir)
    }
})

test('插件重启后任务仍存在，已过点的任务会补唤醒', async () => {
    const dir = tempDir()
    const base = new Date(2026, 11, 29, 12, 0, 0, 0).getTime()
    const first = new WakeScheduler({
        stateDir: dir,
        now: () => base,
        setTimer: () => ({ callback: () => {} }),
        clearTimer: () => {},
        wake: async () => {},
        logFn: () => {},
    })
    let second
    try {
        first.start()
        const result = first.schedule({ year: 2026, month: 12, day: 30, hour: 8, minute: 0 }, REF)
        assert.equal(result.ok, true)
        first.dispose()

        const calls = []
        let callback = null
        let wait = null
        second = new WakeScheduler({
            stateDir: dir,
            now: () => base + 24 * 3600 * 1000,
            setTimer: (fn, ms) => { callback = fn; wait = ms; return { fn } },
            clearTimer: () => {},
            wake: async (ref, prompt) => { calls.push({ ref, prompt }) },
            logFn: () => {},
        })
        second.start()
        assert.equal(wait, 0)
        assert.equal(calls.length, 0)
        callback()
        await new Promise(resolve => setImmediate(resolve))
        assert.equal(calls.length, 1)
        assert.equal(calls[0].prompt, '[2026:12:30,12:00:00][私聊][10001:测试]\n这条定时消息唤醒了你。')
        assert.deepEqual(calls[0].ref, REF)
    }
    finally {
        second?.dispose()
        cleanup(dir)
    }
})

test('schedule_wake 工具只登记并立即返回，不等待后台唤醒', async () => {
    let registered = null
    let observedRef = null
    const scheduler = {
        schedule(args, ref) {
            observedRef = ref
            return {
                ok: true,
                task: { id: 'wake-1' },
                scheduledAtLocal: '2026-12-30 08:00:00',
                timezone: 'Asia/Shanghai',
                delaySeconds: 42,
            }
        },
    }
    const bridge = new ChatBridge({ on() {} }, () => ({}), { scheduler })
    bridge.installScheduleTool({
        tools: {
            register(tool) { registered = tool },
        },
    }, REF)
    assert.equal(registered.name, 'schedule_wake')

    const started = Date.now()
    const result = await registered.execute({ after_seconds: 42, text: '提醒我' }, {})
    assert.ok(Date.now() - started < 200)
    assert.equal(result.ok, true)
    assert.equal(result.id, 'wake-1')
    assert.equal(result.scheduled_at, '2026-12-30 08:00:00')
    assert.equal(result.delay_seconds, 42)
    assert.deepEqual(observedRef, REF)

    const content = registered.output.render({ text: '提醒我' }, result)
    assert.match(content[0].text, /已设置定时唤醒/)
    assert.match(content[0].text, /不用在这里等/)
})

test('schedule_wake 工具返回校验失败时不会登记任务', async () => {
    let registered = null
    const scheduler = { schedule() { throw new Error('校验失败时不应调用 scheduler') } }
    const bridge = new ChatBridge({ on() {} }, () => ({}), { scheduler: null })
    bridge.installScheduleTool({ tools: { register(tool) { registered = tool } } }, REF)
    const result = await registered.execute({ after_seconds: 60 }, {})
    assert.equal(result.ok, false)
    assert.match(result.note, /没有启用/)
})
