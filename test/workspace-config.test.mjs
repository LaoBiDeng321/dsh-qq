import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { WORKSPACE_CONFIG_FILE, applyWorkspaceOverrides, loadWorkspaceKnobs } from '../lib/config/knobs.mjs'

function tempDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-qq-workspace-config-')) }
function cleanup(dir) { try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ } }

const base = {
    onebot: { url: 'ws://127.0.0.1:3001/', botUin: 10002 },
    access: { owners: ['10001'], groups: ['20001'], triggerNames: ['小助手'] },
    quietHours: { enabled: true, start: '00:00', end: '07:00' },
    reply: { chunkChars: 1200, maxBubbles: 5, plainMarkdown: true },
    wake: { groupAwakeMs: 120000, sleep: { enabled: true, bedBeforeMinutes: 5 } },
    randomWake: { enabled: true, dailyMax: 2 },
    promptInjection: { time: true, chatType: true, identity: true },
    persona: 'fish',
    workspaceRoot: '/data/qq-hosts',
}

test('工作区配置只覆盖白名单字段，未写字段沿用公共配置，且不修改原对象', () => {
    const merged = applyWorkspaceOverrides(base, {
        reply: { chunkChars: 600 },
        wake: { sleep: { wakeAfterMinutes: 2 } },
        access: { triggerNames: ['肥鱼'] },
        promptInjection: { time: false },
        onebot: { url: 'ws://evil/' },
        persona: 'other',
        workspaceRoot: '/tmp/other',
        unknown: 1,
    })
    assert.notEqual(merged, base)
    assert.equal(merged.reply.chunkChars, 600)
    assert.equal(merged.reply.maxBubbles, 5)
    assert.equal(merged.wake.groupAwakeMs, 120000)
    assert.equal(merged.wake.sleep.enabled, true)
    assert.equal(merged.wake.sleep.wakeAfterMinutes, 2)
    assert.deepEqual(merged.access.triggerNames, ['肥鱼'])
    assert.deepEqual(merged.access.owners, ['10001'])
    assert.deepEqual(merged.promptInjection, { time: false, chatType: true, identity: true })
    assert.deepEqual(merged.onebot, base.onebot)
    assert.equal(merged.persona, 'fish')
    assert.equal(merged.workspaceRoot, '/data/qq-hosts')
    assert.equal(merged.unknown, undefined)
    // 原公共配置不能被子配置改坏
    assert.equal(base.reply.chunkChars, 1200)
    assert.equal(base.wake.sleep.enabled, true)
    assert.equal(base.wake.sleep.wakeAfterMinutes, undefined)
    assert.deepEqual(base.access.triggerNames, ['小助手'])
})

test('工作区没有 dsh-qq.json 或 JSON 坏了时回退公共配置，有文件时合并', () => {
    const dir = tempDir()
    try {
        assert.equal(loadWorkspaceKnobs(base, dir), base)
        fs.writeFileSync(path.join(dir, WORKSPACE_CONFIG_FILE), '{ bad json', 'utf8')
        assert.equal(loadWorkspaceKnobs(base, dir), base)
        fs.writeFileSync(path.join(dir, WORKSPACE_CONFIG_FILE), JSON.stringify({ reply: { maxBubbles: 7 } }), 'utf8')
        const merged = loadWorkspaceKnobs(base, dir)
        assert.equal(merged.reply.maxBubbles, 7)
        assert.equal(merged.reply.chunkChars, 1200)
        assert.equal(merged.onebot.botUin, 10002)
    }
    finally { cleanup(dir) }
})
