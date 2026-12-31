import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ChatBridge } from '../lib/chat/chat.mjs'
import { applyWorkspaceOverrides, loadKnobs } from '../lib/config/knobs.mjs'

function tempDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-qq-turn-timeout-')) }
function cleanup(dir) { try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ } }

test('reply.turnTimeoutMs 默认为 0（关闭），公共配置和工作区可覆盖为正值', () => {
    const dir = tempDir()
    try {
        const defaults = loadKnobs(dir)
        assert.equal(defaults.reply.turnTimeoutMs, 0)
        fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ reply: { turnTimeoutMs: 5000 } }), 'utf8')
        const configured = loadKnobs(dir)
        assert.equal(configured.reply.turnTimeoutMs, 5000)
        const merged = applyWorkspaceOverrides(configured, { reply: { turnTimeoutMs: 120000 } })
        assert.equal(merged.reply.turnTimeoutMs, 120000)
        assert.equal(configured.reply.turnTimeoutMs, 5000)
    }
    finally { cleanup(dir) }
})

test('captureFor: timeoutMs <= 0 不启用超时，正常结束仍可 resolve', async () => {
    const bridge = Object.create(ChatBridge.prototype)
    bridge.capture = new Map()
    const capture = bridge.captureFor('test-session', 0)
    const pending = bridge.capture.get('test-session')
    assert.ok(pending)
    pending.finish()
    const result = await capture.promise
    assert.deepEqual(result, { text: '', errors: [], types: [] })
    assert.equal(bridge.capture.has('test-session'), false)
})

test('captureFor: 正数 timeoutMs 才触发 turn timeout', async () => {
    const bridge = Object.create(ChatBridge.prototype)
    bridge.capture = new Map()
    const capture = bridge.captureFor('test-session-timeout', 15)
    await assert.rejects(capture.promise, /turn timeout/)
    assert.equal(bridge.capture.has('test-session-timeout'), false)
})
