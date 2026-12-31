import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { MessageBuffer } from '../lib/chat/buffer.mjs'
import { Config_error, normalize_config, validate_values } from '../lib/config/config.mjs'

function fakeClock() {
    let t = 0
    let seq = 0
    const timers = new Map()
    const now = () => t
    const setTimer = (fn, ms) => {
        seq += 1
        timers.set(seq, { at: t + Math.max(0, ms), fn })
        return seq
    }
    const clearTimer = id => { timers.delete(id) }
    const advance = ms => {
        const target = t + ms
        for (;;) {
            let picked = null
            for (const [id, timer] of timers) {
                if (timer.at <= target && (picked === null || timer.at < picked.timer.at)) picked = { id, timer }
            }
            if (picked === null) break
            timers.delete(picked.id)
            t = picked.timer.at
            picked.timer.fn()
        }
        t = target
    }
    return { now, setTimer, clearTimer, advance, pending: () => timers.size }
}

const peer = { type: 'private', id: '10001', name: '主人' }
const group = { type: 'group', id: '20001', name: '测试群' }

function makeBuffer(wake = {}) {
    const clock = fakeClock()
    const flushed = []
    let knobs = {
        wake: {
            privateGapMs: 5000,
            inputStatusTtlMs: 3000,
            stickerHintAfter: 0,
            groupAwakeMs: 0,
            groupTriggerMs: 1000,
            ...wake,
        },
    }
    const buffer = new MessageBuffer({
        getKnobs: () => knobs,
        flush: (ref, text, imageParts) => {
            flushed.push({ ref, text, imageParts })
            return Promise.resolve('')
        },
        now: clock.now,
        setTimer: clock.setTimer,
        clearTimer: clock.clearTimer,
    })
    return { buffer, clock, flushed, setWake: next => { knobs = { wake: { ...knobs.wake, ...next } } } }
}

test('对方正在输入时私聊积攒不顺延到点不发，状态结束后重新计满 privateGapMs', async () => {
    const { buffer, clock, flushed } = makeBuffer()
    await buffer.push(peer, { line: '第一句', imageParts: [] })
    clock.advance(4000)
    assert.equal(flushed.length, 0)
    assert.equal(buffer.noteInputStatus(peer, 1), true)
    // busyUntil = 4000 + 3000 = 7000；结束（7000）后再等 5000 → 12000 才发
    clock.advance(2000)
    assert.equal(flushed.length, 0)
    assert.equal(buffer.noteInputStatus(peer, 1), true)
    // 状态续期到 6000 + 3000 = 9000 → 14000 才发
    clock.advance(7999)
    assert.equal(flushed.length, 0)
    clock.advance(1)
    assert.equal(flushed.length, 1)
    assert.match(flushed[0].text, /第一句/)
    clock.advance(100000)
    assert.equal(flushed.length, 1)
    buffer.disposeAll()
    assert.equal(clock.pending(), 0)
})

test('正在讲话（event_type=3）同样顺延，且消息到达后旧的输入状态作废', async () => {
    const { buffer, clock, flushed } = makeBuffer()
    await buffer.push(peer, { line: '第一句', imageParts: [] })
    clock.advance(3000)
    assert.equal(buffer.noteInputStatus(peer, 3), true)
    // busyUntil = 6000 → 11000 才发；原定 5000 不发
    clock.advance(2000)
    assert.equal(flushed.length, 0)
    clock.advance(500)
    await buffer.push(peer, { line: '第二句', imageParts: [] })
    // 消息已发出：旧的“正在讲话”作废，从 5500 起重新计 5000 → 10500 发
    clock.advance(4999)
    assert.equal(flushed.length, 0)
    clock.advance(1)
    assert.equal(flushed.length, 1)
    assert.match(flushed[0].text, /第一句[\s\S]*第二句/)
    clock.advance(100000)
    assert.equal(flushed.length, 1)
})

test('群聊、未知 event_type、没有积攒消息的输入状态都不挂闹钟', async () => {
    const { buffer, clock, flushed } = makeBuffer()
    assert.equal(buffer.noteInputStatus(group, 1), false)
    assert.equal(buffer.noteInputStatus(peer, 2), false)
    assert.equal(buffer.noteInputStatus(peer, 0), false)
    assert.equal(buffer.noteInputStatus(peer, 1), true)
    assert.equal(clock.pending(), 0)
    clock.advance(100000)
    assert.equal(flushed.length, 0)

    // 状态在消息之前到达：消息到来时状态作废，从消息起正常计 gap
    await buffer.push(peer, { line: '后来的一句', imageParts: [] })
    clock.advance(5000)
    assert.equal(flushed.length, 1)
    clock.advance(100000)
    assert.equal(flushed.length, 1)
})

test('wake.inputStatusTtlMs 默认值与配置校验', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-qq-input-status-'))
    const raw = {
        onebot: { url: 'ws://127.0.0.1:3001/', botUin: '10001' },
        access: { owners: ['10001'] },
        wake: { inputStatusTtlMs: 4000 },
    }
    const { values } = normalize_config(dir, raw, {})
    assert.equal(values.wake.inputStatusTtlMs, 4000)
    const checked = validate_values(values)
    assert.equal(checked.wake.inputStatusTtlMs, 4000)
    assert.equal(checked.wake.privateGapMs, 15000)
    assert.throws(() => validate_values({ ...values, wake: { ...values.wake, inputStatusTtlMs: 500 } }), Config_error)
    const defaults = normalize_config(dir, {}, {})
    assert.equal(defaults.values.wake.inputStatusTtlMs, 10000)
    fs.rmSync(dir, { recursive: true, force: true })
})
