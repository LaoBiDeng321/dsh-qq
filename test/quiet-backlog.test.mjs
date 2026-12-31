import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { QuietBacklog } from '../lib/chat/quiet_backlog.mjs'
import {
    QUIET_MESSAGES_TITLE,
    SleepWakeScheduler,
    build_quiet_wake_prompt,
    quiet_messages_block,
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
    return fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-qq-quiet-backlog-'))
}

function flush() {
    return new Promise(resolve => setImmediate(resolve))
}

test('QuietBacklog 按房间有序积攒、超限省略并持久化文本', () => {
    const dir = temp_dir()
    const file = path.join(dir, 'quiet-backlog.json')
    const ref = { type: 'private', id: '10001', name: '小明' }
    const backlog = new QuietBacklog({ file, limit: 3 })
    for (let i = 1; i <= 5; i += 1) {
        backlog.push(ref, { line: `第${i}条`, imageParts: i === 5 ? [{ type: 'image', id: 'p5' }] : [] }, 1000 + i)
    }
    assert.equal(backlog.count(ref), 3)
    assert.equal(backlog.omitted(ref), 2)
    assert.equal(backlog.count({ type: 'group', id: '10001' }), 0)

    const reloaded = new QuietBacklog({ file, limit: 3 })
    assert.deepEqual(reloaded.refs().map(item => `${item.type}:${item.id}`), ['private:10001'])
    assert.equal(reloaded.count(ref), 3)
    assert.equal(reloaded.omitted(ref), 2)
    const entries = reloaded.take(ref)
    assert.deepEqual(entries.map(entry => entry.line), ['第3条', '第4条', '第5条'])
    // 图片附件不落盘，重载后退化成文本行里的 [图片 ...]
    assert.deepEqual(entries[2].imageParts, [])
    assert.equal(reloaded.count(ref), 0)
    assert.equal(new QuietBacklog({ file, limit: 3 }).refs().length, 0)

    // 同进程内取走时保留 imageParts，交给唤醒回合作为附件传给模型。
    const live = new QuietBacklog({ file: path.join(dir, 'live.json') })
    live.push(ref, { line: '带图', imageParts: [{ type: 'image', id: 'x' }] }, 5)
    assert.deepEqual(live.take(ref)[0].imageParts, [{ type: 'image', id: 'x' }])
    assert.deepEqual(live.take(ref), [])
})

test('quiet_messages_block 无消息返回空串，有省略时注明条数', () => {
    assert.equal(quiet_messages_block([]), '')
    assert.equal(quiet_messages_block(null, 3), '')
    const block = quiet_messages_block([{ line: '[03:00][小明]：在吗' }], 2)
    assert.match(block, new RegExp(`^\\n\\n\\${QUIET_MESSAGES_TITLE}\n`))
    assert.match(block, /\[更早的 2 条消息已省略\]/)
    assert.match(block, /\[03:00\]\[小明\]：在吗$/)
    const prompt = build_quiet_wake_prompt({ entries: [{ line: '[03:00][小明]：在吗' }], omitted: 1 })
    assert.match(prompt, /^【睡醒】/)
    assert.match(prompt, /下面是你睡着期间收到的消息/)
    assert.match(prompt, /\[更早的 1 条消息已省略\]/)
    assert.match(prompt, /\[03:00\]\[小明\]：在吗$/)
})

test('睡前唤醒不取积压；起床唤醒把睡着期间的消息拼在提示后并带上图片', async () => {
    const dir = temp_dir()
    const knobs = make_knobs()
    let now = local_ms(2026, 12, 31, 1, 55, 10)
    const backlog = new QuietBacklog({ file: path.join(dir, 'quiet-backlog.json') })
    const privateRef = { type: 'private', id: '10001' }
    const groupRef = { type: 'group', id: '900001', name: '测试群' }
    const calls = []
    const scheduler = new SleepWakeScheduler({
        state_dir: dir,
        get_knobs: () => knobs,
        quiet_backlog: backlog,
        now: () => now,
        set_interval: () => 1,
        clear_interval: () => {},
        log_fn: () => {},
        wake: async (ref, prompt, event) => { calls.push({ ref, prompt, event }); return { sent: true } },
    })
    scheduler.start()
    await flush()
    assert.equal(calls.length, 2)
    for (const call of calls) {
        assert.equal(call.event.kind, 'bed')
        assert.equal(call.prompt.includes(QUIET_MESSAGES_TITLE), false)
    }

    // 进入免打扰后收到消息：只积攒，不触发回合。
    now = local_ms(2026, 12, 31, 3, 0, 0)
    backlog.push(privateRef, {
        line: '[2026:12:31,03:10:00][小明]：睡了吗',
        imageParts: [{ type: 'image', id: 'img1' }],
    }, local_ms(2026, 12, 31, 3, 10))
    backlog.push(groupRef, { line: '[2026:12:31,03:20:00][900001:测试群][小红]：早上好', imageParts: [] }, local_ms(2026, 12, 31, 3, 20))
    scheduler.tick()
    await flush()
    assert.equal(calls.length, 2)
    assert.equal(backlog.count(privateRef), 1)
    assert.equal(backlog.count(groupRef), 1)

    // 起床唤醒：消息拼在「请问声早」之后。
    now = local_ms(2026, 12, 31, 7, 1, 5)
    scheduler.tick()
    await flush()
    assert.equal(calls.length, 4)
    const wakeCalls = calls.slice(2)
    assert.deepEqual(wakeCalls.map(call => `${call.event.kind}:${call.ref.type}:${call.ref.id}`), ['wake:private:10001', 'wake:group:900001'])

    const privateCall = wakeCalls[0]
    assert.match(privateCall.prompt, /【作息·起床】/)
    const base_end = privateCall.prompt.indexOf('请向对方自然地问声早')
    const title_at = privateCall.prompt.indexOf(QUIET_MESSAGES_TITLE)
    const message_at = privateCall.prompt.indexOf('[2026:12:31,03:10:00][小明]：睡了吗')
    assert.ok(base_end >= 0 && base_end < title_at && title_at < message_at)
    assert.equal(privateCall.event.quietEntries, 1)
    assert.deepEqual(privateCall.event.imageParts, [{ type: 'image', id: 'img1' }])

    const groupCall = wakeCalls[1]
    assert.match(groupCall.prompt, /请向群里的大家自然地问声早/)
    assert.ok(groupCall.prompt.indexOf('请向群里的大家自然地问声早') < groupCall.prompt.indexOf(QUIET_MESSAGES_TITLE))
    assert.match(groupCall.prompt, /\[2026:12:31,03:20:00\]\[900001:测试群\]\[小红\]：早上好/)
    assert.equal(groupCall.event.quietEntries, 1)
    assert.deepEqual(groupCall.event.imageParts, [])
    assert.equal(backlog.count(privateRef), 0)
    assert.equal(backlog.count(groupRef), 0)

    scheduler.tick()
    await flush()
    assert.equal(calls.length, 4)
    scheduler.dispose()
})

test('免打扰已结束但起床唤醒还没到点时，积压留到起床唤醒再拼进去', async () => {
    const dir = temp_dir()
    const knobs = make_knobs({ sleep: { wakeAfterMinutes: 5 } })
    let now = local_ms(2026, 12, 31, 7, 0, 10)
    const backlog = new QuietBacklog()
    const ref = { type: 'private', id: '10001' }
    backlog.push(ref, { line: '[2026:12:31,03:10:00][小明]：早安前的问题' }, local_ms(2026, 12, 31, 3, 10))
    const calls = []
    const scheduler = new SleepWakeScheduler({
        state_dir: dir,
        get_knobs: () => knobs,
        quiet_backlog: backlog,
        now: () => now,
        set_interval: () => 1,
        clear_interval: () => {},
        log_fn: () => {},
        wake: async (ref, prompt, event) => { calls.push({ ref, prompt, event }); return { sent: true } },
    })
    scheduler.start()
    await flush()
    assert.equal(calls.length, 0)
    assert.equal(backlog.count(ref), 1)

    now = local_ms(2026, 12, 31, 7, 5, 5)
    scheduler.tick()
    await flush()
    assert.equal(calls.length, 2)
    const privateCall = calls.find(call => call.ref.type === 'private')
    const groupCall = calls.find(call => call.ref.type === 'group')
    assert.equal(privateCall.event.kind, 'wake')
    assert.match(privateCall.prompt, /作息·起床/)
    assert.ok(privateCall.prompt.indexOf('请向对方自然地问声早') < privateCall.prompt.indexOf(QUIET_MESSAGES_TITLE))
    assert.match(privateCall.prompt, /\[2026:12:31,03:10:00\]\[小明\]：早安前的问题/)
    assert.equal(privateCall.event.quietEntries, 1)
    // 没有积压的群照常只发起床问候，不带睡着期间消息块。
    assert.equal(groupCall.event.kind, 'wake')
    assert.equal(groupCall.prompt.includes(QUIET_MESSAGES_TITLE), false)
    assert.equal(groupCall.event.quietEntries, 0)
    assert.equal(backlog.count(ref), 0)
    scheduler.dispose()
})

test('没有作息唤醒时，免打扰结束后的 tick 兜底把积压消息当作唤醒信息处理一次', async () => {
    const dir = temp_dir()
    const knobs = make_knobs({ sleep: { enabled: false } })
    let now = local_ms(2026, 12, 31, 3, 0, 10)
    const backlog = new QuietBacklog()
    const ref = { type: 'private', id: '10001' }
    backlog.push(ref, { line: '[2026:12:31,03:00:00][小明]：睡着时发的', imageParts: [{ type: 'image', id: 'sleep-pic' }] }, local_ms(2026, 12, 31, 3, 0))
    const calls = []
    const scheduler = new SleepWakeScheduler({
        state_dir: dir,
        get_knobs: () => knobs,
        quiet_backlog: backlog,
        now: () => now,
        set_interval: () => 1,
        clear_interval: () => {},
        log_fn: () => {},
        wake: async (ref, prompt, event) => { calls.push({ ref, prompt, event }); return { sent: true } },
    })
    scheduler.start()
    await flush()
    assert.equal(calls.length, 0)
    assert.equal(backlog.count(ref), 1)

    now = local_ms(2026, 12, 31, 7, 0, 10)
    scheduler.tick()
    await flush()
    assert.equal(calls.length, 1)
    assert.equal(calls[0].event.kind, 'quiet')
    assert.equal(calls[0].event.quietEntries, 1)
    assert.deepEqual(calls[0].event.imageParts, [{ type: 'image', id: 'sleep-pic' }])
    assert.match(calls[0].prompt, /^\[\d{4}:\d{2}:\d{2},\d{2}:\d{2}:\d{2}\]\[私聊\]\[10001/)
    assert.match(calls[0].prompt, /【睡醒】免打扰已经结束/)
    assert.match(calls[0].prompt, /下面是你睡着期间收到的消息/)
    assert.match(calls[0].prompt, /\[2026:12:31,03:00:00\]\[小明\]：睡着时发的/)
    assert.equal(backlog.count(ref), 0)

    now = local_ms(2026, 12, 31, 7, 0, 25)
    scheduler.tick()
    await flush()
    assert.equal(calls.length, 1)
    scheduler.dispose()
})
