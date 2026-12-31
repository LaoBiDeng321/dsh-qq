import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DEFAULT_RANDOM_WAKE, RandomWakeScheduler, buildRandomWakePrompt, isSilentReply, sampleWakeDelayMs } from '../lib/wake/random-wake.mjs'

function tempDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-qq-random-wake-')) }
function cleanup(dir) { try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ } }
const OWNER = '10001'
const knobs = { access: { owners: [OWNER], groups: [] }, randomWake: { ...DEFAULT_RANDOM_WAKE, meanMinutes: 300, minMinutes: 120, maxMinutes: 480, dailyMax: 2 } }
const flush = () => new Promise(resolve => setImmediate(resolve))

test('随机间隔：夹在 min/max 之间，中位附近合理', () => {
    const cfg = { meanMinutes: 300, minMinutes: 120, maxMinutes: 480 }
    assert.equal(sampleWakeDelayMs(cfg, () => 0), 120 * 60_000)
    assert.equal(sampleWakeDelayMs(cfg, () => 0.999999), 480 * 60_000)
    const mid = sampleWakeDelayMs(cfg, () => 0.5)
    assert.ok(mid > 180 * 60_000 && mid < 240 * 60_000, 'median should be ~3.5h, got ' + mid)
})

test('沉默判定：[SILENT]、空回复、静默标记都算沉默，正常文本不算', () => {
    assert.equal(isSilentReply(''), true)
    assert.equal(isSilentReply('[SILENT]'), true)
    assert.equal(isSilentReply('  <silent/> '), true)
    assert.equal(isSilentReply('【静默】'), true)
    assert.equal(isSilentReply('在干嘛喵'), false)
    const prompt = buildRandomWakePrompt({ now: 1 })
    assert.ok(prompt.includes('[SILENT]'))
    assert.ok(prompt.includes('整理一下自己的笔记'))
    assert.ok(prompt.includes('自己真正感兴趣'))
})

test('启动后为私聊主人建计时，有活动就重置', () => {
    const dir = tempDir()
    try {
        let now = new Date(2026, 11, 30, 12, 0, 0).getTime()
        const wakeCalls = []
        const s = new RandomWakeScheduler({
            stateDir: dir, getKnobs: () => knobs, wake: async (...args) => { wakeCalls.push(args); return { sent: true } },
            now: () => now, rand: () => 0.5, setIntervalFn: () => 1, clearIntervalFn: () => {},
        })
        s.start()
        const entry = s.state.chats['private:' + OWNER]
        assert.ok(entry !== undefined)
        const firstNext = entry.nextAt
        assert.ok(firstNext > now)
        now += 60 * 60_000
        s.noteActivity({ type: 'private', id: OWNER })
        assert.equal(s.state.chats['private:' + OWNER].lastActivityAt, now)
        assert.equal(s.state.chats['private:' + OWNER].nextAt, now + sampleWakeDelayMs(knobs.randomWake, () => 0.5))
        assert.equal(s.state.chats['private:' + OWNER].attemptsToday, 0)
        assert.equal(wakeCalls.length, 0)
        s.stop()
    }
    finally { cleanup(dir) }
})

test('到点触发一次，静默不算发送，同拍不重复', async () => {
    const dir = tempDir()
    try {
        let now = new Date(2026, 11, 30, 12, 0, 0).getTime()
        const calls = []
        let quiet = false
        const s = new RandomWakeScheduler({
            stateDir: dir, getKnobs: () => knobs, isQuiet: () => quiet,
            wake: async (ref, prompt) => { calls.push({ ref, prompt }); return { sent: false } },
            now: () => now, rand: () => 0.5, setIntervalFn: () => 1, clearIntervalFn: () => {},
        })
        s.start()
        const entry = s.state.chats['private:' + OWNER]
        // quiet 时不醒
        now = entry.nextAt + 1000
        quiet = true
        s.tick()
        assert.equal(calls.length, 0)
        quiet = false
        s.tick()
        await flush()
        assert.equal(calls.length, 1)
        assert.equal(calls[0].ref.type, 'private')
        assert.equal(calls[0].ref.id, OWNER)
        assert.ok(calls[0].prompt.includes('[SILENT]'))
        assert.match(calls[0].prompt, /^\[\d{4}:\d{2}:\d{2},\d{2}:\d{2}:\d{2}\]\[私聊\]\[10001\]\n/)
        await flush(); await flush()
        assert.equal(entry.attemptsToday, 1)
        assert.equal(entry.lastSentAt, 0)
        // 马上再 tick 不应重复
        s.tick()
        assert.equal(calls.length, 1)
        s.stop()
    }
    finally { cleanup(dir) }
})

test('每日上限与跨天重置、持久化', async () => {
    const dir = tempDir()
    try {
        let now = new Date(2026, 11, 30, 12, 0, 0).getTime()
        let calls = 0
        const quietCfg = { ...knobs, randomWake: { ...knobs.randomWake, dailyMax: 1 } }
        const s = new RandomWakeScheduler({
            stateDir: dir, getKnobs: () => quietCfg,
            wake: async () => { calls += 1; return { sent: true } },
            now: () => now, rand: () => 0.5, setIntervalFn: () => 1, clearIntervalFn: () => {},
        })
        s.start()
        const entry = s.state.chats['private:' + OWNER]
        now = entry.nextAt + 1000
        s.tick()
        await flush(); await flush()
        assert.equal(calls, 1)
        assert.equal(entry.attemptsToday, 1)
        assert.ok(entry.lastSentAt > 0)
        // 同一天再到期也不触发
        now = entry.nextAt + 1000
        s.tick()
        await flush()
        assert.equal(calls, 1)
        // 跨天重置后可再触发
        now = new Date(2026, 11, 31, 12, 0, 0).getTime()
        const entry2 = s.state.chats['private:' + OWNER]
        entry2.nextAt = now - 1
        s.tick()
        await flush(); await flush()
        assert.equal(calls, 2)
        assert.equal(entry2.attemptsToday, 1)
        s.stop()

        // 状态文件落盘，新实例能读回
        const reloaded = new RandomWakeScheduler({
            stateDir: dir, getKnobs: () => quietCfg, wake: async () => ({ sent: false }),
            now: () => now, rand: () => 0.5, setIntervalFn: () => 1, clearIntervalFn: () => {},
        })
        reloaded.start()
        assert.ok(reloaded.state.chats['private:' + OWNER].lastActivityAt > 0)
        reloaded.stop()
    }
    finally { cleanup(dir) }
})
