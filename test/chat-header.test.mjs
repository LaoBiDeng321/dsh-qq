import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chat_time_stamp, format_chat_header, with_chat_header } from '../lib/chat/chat_header.mjs'
import { buildHandoverPrompt, buildHandoverStartPrompt } from '../lib/chat/handover.mjs'
import { build_sleep_wake_prompt } from '../lib/wake/sleep-wake.mjs'
import { WakeScheduler } from '../lib/wake/schedule.mjs'

const AT = new Date(2026, 11, 31, 21, 22, 10, 0).getTime()

test('时间戳用本地年月日时分秒，不补前导零以外的东西', () => {
    assert.equal(chat_time_stamp(AT), '2026:12:31,21:22:10')
    assert.equal(chat_time_stamp(new Date(2026, 0, 2, 3, 4, 5, 0).getTime()), '2026:01:02,03:04:05')
})

test('群聊、私聊、缺名字时的抬头格式', () => {
    assert.equal(format_chat_header({ type: 'group', id: '1056281065', name: '奇点科技工作室' }, AT), '[2026:12:31,21:22:10][群聊][1056281065:奇点科技工作室]')
    assert.equal(format_chat_header({ type: 'private', id: '3097914916', name: '测试主人' }, AT), '[2026:12:31,21:22:10][私聊][3097914916:测试主人]')
    assert.equal(format_chat_header({ type: 'private', id: '3097914916', name: '' }, AT), '[2026:12:31,21:22:10][私聊][3097914916]')
    assert.equal(format_chat_header({ type: 'private', id: '3097914916' }, AT), '[2026:12:31,21:22:10][私聊][3097914916]')
    assert.equal(format_chat_header({ type: 'group', id: '', name: '无名群' }, AT), '[2026:12:31,21:22:10][群聊][无名群]')
})

test('抬头拼在提示词最前面，空提示词只有抬头', () => {
    const ref = { type: 'group', id: '1056281065', name: '奇点科技工作室' }
    assert.equal(with_chat_header(ref, '正文', AT), '[2026:12:31,21:22:10][群聊][1056281065:奇点科技工作室]\n正文')
    assert.equal(with_chat_header(ref, '', AT), '[2026:12:31,21:22:10][群聊][1056281065:奇点科技工作室]')
})

test('抬头的三个片段可以分别关闭，全关时不注入任何抬头', () => {
    const ref = { type: 'group', id: '1056281065', name: '奇点科技工作室' }
    assert.equal(format_chat_header(ref, AT, { time: false }), '[群聊][1056281065:奇点科技工作室]')
    assert.equal(format_chat_header(ref, AT, { chatType: false }), '[2026:12:31,21:22:10][1056281065:奇点科技工作室]')
    assert.equal(format_chat_header(ref, AT, { identity: false }), '[2026:12:31,21:22:10][群聊]')
    assert.equal(format_chat_header(ref, AT, { time: false, identity: false }), '[群聊]')
    assert.equal(format_chat_header(ref, AT, { time: false, chatType: false, identity: false }), '')
    assert.equal(with_chat_header(ref, '正文', AT, { time: false, identity: false }), '[群聊]\n正文')
    assert.equal(with_chat_header(ref, '正文', AT, { time: false, chatType: false, identity: false }), '正文')
})

test('交接提醒和交接唤醒的提示词带抬头，不传 ref 时保持原样', () => {
    const ref = { type: 'private', id: '3097914916', name: '测试主人' }
    const metrics = { reasons: ['上下文已达到 70%'] }
    const plain = buildHandoverPrompt(metrics)
    assert.ok(!plain.startsWith('['))
    assert.equal(buildHandoverPrompt(metrics, { ref, now: AT }), with_chat_header(ref, plain, AT))

    const startArgs = { handover: '交接正文', source: 'tool', pending: [], now: AT }
    const plainStart = buildHandoverStartPrompt(startArgs)
    assert.ok(!plainStart.startsWith('['))
    assert.equal(buildHandoverStartPrompt({ ...startArgs, ref }), with_chat_header(ref, plainStart, AT))
    const injection = { time: false, chatType: true, identity: false }
    assert.equal(buildHandoverPrompt(metrics, { ref, now: AT, promptInjection: injection }), with_chat_header(ref, plain, AT, injection))
    assert.equal(buildHandoverStartPrompt({ ...startArgs, ref, promptInjection: injection }), with_chat_header(ref, plainStart, AT, injection))
})

test('早晚安睡眠唤醒的提示词带抬头，不传 ref 时保持原样', () => {
    const ref = { type: 'group', id: '1056281065', name: '奇点科技工作室' }
    const anchor = { start: 23 * 60, end: 7 * 60, bed_before_minutes: 30, wake_after_minutes: 10 }
    const body = build_sleep_wake_prompt({ kind: 'bed', now_ms: AT, anchor, ref })
    assert.ok(!body.startsWith('['))
    assert.ok(body.includes('群里的大家'))
    assert.equal(with_chat_header(ref, body, AT), '[2026:12:31,21:22:10][群聊][1056281065:奇点科技工作室]\n' + body)
})

test('定时唤醒会先用最新群名解析 ref，再拼抬头', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-qq-wake-header-'))
    let now = AT
    let callback = null
    const calls = []
    const scheduler = new WakeScheduler({
        stateDir: dir,
        now: () => now,
        setTimer: (fn) => { callback = fn; return { fn } },
        clearTimer: () => {},
        resolveRef: async ref => ({ ...ref, name: '最新群名' }),
        wake: async (ref, prompt) => { calls.push({ ref, prompt }) },
        logFn: () => {},
    })
    try {
        scheduler.start()
        const result = scheduler.schedule({ after_seconds: 60, text: '开会' }, { type: 'group', id: '1056281065', name: '旧群名' })
        assert.equal(result.ok, true)
        now += 60_000
        callback()
        await new Promise(resolve => setImmediate(resolve))
        assert.equal(calls.length, 1)
        assert.deepEqual(calls[0].ref, { type: 'group', id: '1056281065', name: '最新群名' })
        assert.ok(calls[0].prompt.startsWith('[2026:12:31,21:23:10][群聊][1056281065:最新群名]\n'))
    }
    finally {
        scheduler.dispose()
        fs.rmSync(dir, { recursive: true, force: true })
    }
})

test('定时唤醒按聊天自己的提示词注入配置裁剪抬头', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-qq-wake-header-options-'))
    let now = AT
    let callback = null
    const calls = []
    const scheduler = new WakeScheduler({
        stateDir: dir,
        now: () => now,
        setTimer: (fn) => { callback = fn; return { fn } },
        clearTimer: () => {},
        resolveRef: async ref => ({ ...ref, name: '最新群名' }),
        getKnobs: () => ({ promptInjection: { time: false, chatType: true, identity: false } }),
        wake: async (ref, prompt) => { calls.push({ ref, prompt }) },
        logFn: () => {},
    })
    try {
        scheduler.start()
        scheduler.schedule({ after_seconds: 60, text: '开会' }, { type: 'group', id: '1056281065', name: '旧群名' })
        now += 60_000
        callback()
        await new Promise(resolve => setImmediate(resolve))
        assert.equal(calls.length, 1)
        assert.equal(calls[0].prompt, '[群聊]\n这条定时消息唤醒了你。\n备注：开会')
    }
    finally {
        scheduler.dispose()
        fs.rmSync(dir, { recursive: true, force: true })
    }
})
