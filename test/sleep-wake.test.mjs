import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { loadKnobs } from '../lib/config/knobs.mjs'
import {
    SleepWakeScheduler,
    build_sleep_wake_prompt,
    sleep_wake_anchor,
    sleep_wake_config,
    sleep_wake_due,
    sleep_wake_window,
} from '../lib/wake/sleep-wake.mjs'

function local_ms(year, month, day, hour, minute, second = 0) {
    return new Date(year, month - 1, day, hour, minute, second, 0).getTime()
}

function make_knobs(overrides = {}) {
    return {
        quietHours: { enabled: true, start: '02:00', end: '07:00', ...(overrides.quietHours || {}) },
        wake: {
            sleep: { enabled: true, bedBeforeMinutes: 5, wakeAfterMinutes: 1, ...(overrides.sleep || {}) },
        },
        access: { owners: ['10001'], groups: ['900001'], ...(overrides.access || {}) },
    }
}

function temp_dir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-qq-sleep-wake-'))
}

function flush() {
    return new Promise(resolve => setImmediate(resolve))
}

test('sleep wake config clamps offsets and reads the live fields', () => {
    assert.deepEqual(sleep_wake_config(make_knobs()), { enabled: true, group: true, guests: true, bed_before_minutes: 5, wake_after_minutes: 1 })
    assert.deepEqual(sleep_wake_config(make_knobs({ sleep: { enabled: false, bedBeforeMinutes: -4, wakeAfterMinutes: 999 } })), { enabled: false, group: true, guests: true, bed_before_minutes: 0, wake_after_minutes: 240 })
    assert.deepEqual(sleep_wake_config(make_knobs({ sleep: { group: false, guests: false } })), { enabled: true, group: false, guests: false, bed_before_minutes: 5, wake_after_minutes: 1 })
})

test('loadKnobs keeps default sleep offsets when config only overrides enabled', () => {
    const dir = temp_dir()
    fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ wake: { sleep: { enabled: false } } }))
    assert.deepEqual(loadKnobs(dir).wake.sleep, { enabled: false, bedBeforeMinutes: 5, wakeAfterMinutes: 1, group: true, guests: true })
})

test('anchors cover same-day and cross-midnight quiet hours', () => {
    const same = sleep_wake_anchor(make_knobs(), local_ms(2026, 12, 31, 1, 0))
    assert.equal(same.day_key, '2026-12-31')
    assert.equal(same.bed_ms, local_ms(2026, 12, 31, 1, 55))
    assert.equal(same.wake_ms, local_ms(2026, 12, 31, 7, 1))

    const cross = sleep_wake_anchor(make_knobs({ quietHours: { start: '23:00', end: '07:00' }, sleep: { bedBeforeMinutes: 5, wakeAfterMinutes: 1 } }), local_ms(2026, 12, 31, 1, 0))
    assert.equal(cross.day_key, '2026-12-31')
    assert.equal(cross.bed_ms, local_ms(2026, 12, 31, 22, 55))
    assert.equal(cross.wake_ms, local_ms(2027, 1, 1, 7, 1))

    // 凌晨 7 点前的起床点属于前一天开始的睡眠时段。
    const morning = sleep_wake_anchor(make_knobs({ quietHours: { start: '23:00', end: '07:00' }, sleep: { bedBeforeMinutes: 5, wakeAfterMinutes: 1 } }), local_ms(2027, 1, 1, 7, 0), -1)
    assert.equal(morning.bed_ms, local_ms(2026, 12, 31, 22, 55))
    assert.equal(morning.wake_ms, local_ms(2027, 1, 1, 7, 1))
})

test('due points fire at bed/wake targets and respect the catch-up window', () => {
    const knobs = make_knobs()
    assert.equal(sleep_wake_due(knobs, local_ms(2026, 12, 31, 1, 54, 59)).length, 0)
    const bed = sleep_wake_due(knobs, local_ms(2026, 12, 31, 1, 55, 0))
    assert.equal(bed.length, 1)
    assert.equal(bed[0].kind, 'bed')
    assert.equal(bed[0].late_ms, 0)
    assert.equal(sleep_wake_due(knobs, local_ms(2026, 12, 31, 2, 4, 59))[0].kind, 'bed')
    assert.equal(sleep_wake_due(knobs, local_ms(2026, 12, 31, 2, 5, 1)).length, 0)
    assert.equal(sleep_wake_due(knobs, local_ms(2026, 12, 31, 3, 0, 0)).length, 0)
    const wake = sleep_wake_due(knobs, local_ms(2026, 12, 31, 7, 1, 3))
    assert.equal(wake.length, 1)
    assert.equal(wake[0].kind, 'wake')
    assert.equal(wake[0].late_ms, 3000)
    assert.equal(sleep_wake_due(knobs, local_ms(2026, 12, 31, 7, 11, 0)).length, 1)
    assert.equal(sleep_wake_due(knobs, local_ms(2026, 12, 31, 7, 11, 1)).length, 0)
})

test('disabled sleep wake or quiet hours produces no points', () => {
    for (const knobs of [
        make_knobs({ sleep: { enabled: false } }),
        make_knobs({ quietHours: { enabled: false } }),
        make_knobs({ quietHours: { start: '02:00', end: '02:00' } }),
        make_knobs({ quietHours: { start: 'bad', end: '07:00' } }),
    ]) {
        assert.equal(sleep_wake_anchor(knobs, local_ms(2026, 12, 31, 1, 0)), null)
        assert.deepEqual(sleep_wake_due(knobs, local_ms(2026, 12, 31, 1, 55)), [])
    }
})

test('prompt names the time, offset and destination kind', () => {
    const anchor = sleep_wake_anchor(make_knobs(), local_ms(2026, 12, 31, 1, 0))
    const bed = build_sleep_wake_prompt({ kind: 'bed', now_ms: anchor.bed_ms, anchor, ref: { type: 'private', id: '10001' } })
    assert.match(bed, /作息·睡前/)
    assert.match(bed, /01:55/)
    assert.match(bed, /对方/)
    assert.match(bed, /自然地道一声晚安/)
    const wake = build_sleep_wake_prompt({ kind: 'wake', now_ms: anchor.wake_ms, anchor, ref: { type: 'group', id: '900001' } })
    assert.match(wake, /作息·起床/)
    assert.match(wake, /07:01/)
    assert.match(wake, /群里的大家/)
    assert.match(wake, /自然地问声早/)
    for (const prompt of [bed, wake]) {
        assert.equal(prompt.includes('纯文字'), false)
        assert.equal(prompt.includes('纯文本'), false)
        assert.equal(prompt.includes('不要调用工具'), false)
        assert.equal(prompt.includes('不要提到'), false)
    }
})

test('random wake is suppressed from bedtime opening through wake opening', () => {
    const knobs = make_knobs()
    assert.equal(sleep_wake_window(knobs, local_ms(2026, 12, 31, 1, 54, 59)), false)
    assert.equal(sleep_wake_window(knobs, local_ms(2026, 12, 31, 1, 55)), true)
    assert.equal(sleep_wake_window(knobs, local_ms(2026, 12, 31, 3, 0)), true)
    assert.equal(sleep_wake_window(knobs, local_ms(2026, 12, 31, 7, 0, 59)), true)
    assert.equal(sleep_wake_window(knobs, local_ms(2026, 12, 31, 7, 1)), false)
    assert.equal(sleep_wake_window(knobs, local_ms(2026, 12, 31, 12, 0)), false)
})

test('scheduler wakes owners once per occurrence and persists dedupe state', async () => {
    const dir = temp_dir()
    const knobs = make_knobs()
    let now = local_ms(2026, 12, 31, 1, 55, 10)
    const calls = []
    let interval_fn = null
    const scheduler = new SleepWakeScheduler({
        state_dir: dir,
        get_knobs: () => knobs,
        now: () => now,
        set_interval: fn => { interval_fn = fn; return 1 },
        clear_interval: () => {},
        log_fn: () => {},
        wake: async (ref, prompt, event) => { calls.push({ ref, prompt, event }); return { sent: true } },
    })
    scheduler.start()
    await flush()
    assert.equal(typeof interval_fn, 'function')
    assert.deepEqual(calls.map(call => `${call.event.kind}:${call.ref.type}:${call.ref.id}`), ['bed:private:10001', 'bed:group:900001'])
    assert.match(calls[0].prompt, /作息·睡前/)
    assert.match(calls[0].prompt, /^\[\d{4}:\d{2}:\d{2},\d{2}:\d{2}:\d{2}\]\[私聊\]\[10001/)

    scheduler.tick()
    await flush()
    assert.equal(calls.length, 2)
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'sleep-wakes.json'), 'utf8'))
    assert.equal(Object.keys(saved.sent).length, 2)

    now = local_ms(2026, 12, 31, 7, 1, 10)
    scheduler.tick()
    await flush()
    assert.deepEqual(calls.slice(2).map(call => `${call.event.kind}:${call.ref.type}:${call.ref.id}`), ['wake:private:10001', 'wake:group:900001'])
    scheduler.dispose()

    // 重载后同一次唤醒不会重发。
    const reloaded_calls = []
    const reloaded = new SleepWakeScheduler({
        state_dir: dir,
        get_knobs: () => knobs,
        now: () => now,
        set_interval: () => 1,
        clear_interval: () => {},
        log_fn: () => {},
        wake: async (ref, prompt, event) => { reloaded_calls.push({ ref, prompt, event }); return { sent: true } },
    })
    reloaded.start()
    await flush()
    assert.equal(reloaded_calls.length, 0)
    reloaded.dispose()

    // 第二天是新的一次作息。
    const next_calls = []
    const next_day = new SleepWakeScheduler({
        state_dir: dir,
        get_knobs: () => knobs,
        now: () => local_ms(2027, 1, 1, 1, 55, 10),
        set_interval: () => 1,
        clear_interval: () => {},
        log_fn: () => {},
        wake: async (ref, prompt, event) => { next_calls.push({ ref, prompt, event }); return { sent: true } },
    })
    next_day.start()
    await flush()
    assert.equal(next_calls.length, 2)
    next_day.dispose()
})

test('scheduler honors per-room disable and sleep.enabled false', async () => {
    const dir = temp_dir()
    const base = make_knobs()
    const now = local_ms(2026, 12, 31, 1, 55, 10)
    const calls = []
    const scheduler = new SleepWakeScheduler({
        state_dir: dir,
        now: () => now,
        set_interval: () => 1,
        clear_interval: () => {},
        log_fn: () => {},
        get_knobs: ref => ref?.type === 'private' ? make_knobs({ sleep: { enabled: false } }) : base,
        wake: async ref => { calls.push(ref); return { sent: true } },
    })
    scheduler.start()
    await flush()
    // 私聊被禁用；群聊默认仍在作息唤醒范围里，照常睡前唤醒。
    assert.deepEqual(calls.map(ref => `${ref.type}:${ref.id}`), ['group:900001'])
    scheduler.dispose()

    const disabled_calls = []
    const disabled = new SleepWakeScheduler({
        state_dir: temp_dir(),
        now: () => now,
        set_interval: () => 1,
        clear_interval: () => {},
        log_fn: () => {},
        get_knobs: () => make_knobs({ sleep: { enabled: false } }),
        wake: async ref => { disabled_calls.push(ref); return { sent: true } },
    })
    disabled.start()
    await flush()
    assert.equal(disabled_calls.length, 0)
    disabled.dispose()
})

test('scheduler skips work while disconnected and when reply is silent', async () => {
    const dir = temp_dir()
    const now = local_ms(2026, 12, 31, 1, 55, 10)
    let ready = false
    const calls = []
    const scheduler = new SleepWakeScheduler({
        state_dir: dir,
        get_knobs: () => make_knobs({ access: { owners: ['10001'], groups: [] } }),
        is_ready: () => ready,
        now: () => now,
        set_interval: () => 1,
        clear_interval: () => {},
        log_fn: () => {},
        wake: async ref => { calls.push(ref); return { sent: false } },
    })
    scheduler.start()
    await flush()
    assert.equal(calls.length, 0)
    ready = true
    scheduler.tick()
    await flush()
    assert.equal(calls.length, 1)
    scheduler.tick()
    await flush()
    assert.equal(calls.length, 1)
    scheduler.dispose()
})

test('group and guest wake targets follow the wake.sleep switches', async () => {
    const now = local_ms(2026, 12, 31, 1, 55, 10)
    const run = async knobs => {
        const calls = []
        const scheduler = new SleepWakeScheduler({
            state_dir: temp_dir(),
            get_knobs: () => knobs,
            now: () => now,
            set_interval: () => 1,
            clear_interval: () => {},
            log_fn: () => {},
            wake: async ref => { calls.push(ref); return { sent: true } },
        })
        scheduler.start()
        await flush()
        scheduler.dispose()
        return calls.map(ref => `${ref.type}:${ref.id}`)
    }
    const full = { owners: ['10001'], guests: ['10002'], groups: ['900001'] }
    assert.deepEqual(await run(make_knobs({ access: full })), ['private:10001', 'private:10002', 'group:900001'])
    assert.deepEqual(await run(make_knobs({ sleep: { guests: false }, access: full })), ['private:10001', 'group:900001'])
    assert.deepEqual(await run(make_knobs({ sleep: { group: false, guests: false }, access: full })), ['private:10001'])
})

test('in-flight wake suppresses random wake even exactly at wake target', async () => {
    const dir = temp_dir()
    const knobs = make_knobs({ access: { owners: ['10001'], groups: [] } })
    let now = local_ms(2026, 12, 31, 7, 1, 5)
    let release
    const gate = new Promise(resolve => { release = resolve })
    const scheduler = new SleepWakeScheduler({
        state_dir: dir,
        get_knobs: () => knobs,
        now: () => now,
        set_interval: () => 1,
        clear_interval: () => {},
        log_fn: () => {},
        wake: async () => { await gate; return { sent: true } },
    })
    scheduler.start()
    const owner = { type: 'private', id: '10001' }
    assert.equal(scheduler.suppresses_random(owner), true)
    release()
    await flush()
    assert.equal(scheduler.suppresses_random(owner), false)
    scheduler.dispose()
})
