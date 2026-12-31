import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ChatBridge, OUTBOUND_KEY } from '../lib/chat/chat.mjs'

function tempDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-qq-outbound-')) }
function cleanup(dir) { try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ } }

function registerTools(bridge) {
    const registered = new Map()
    const agentCtx = { tools: { register: tool => registered.set(tool.name, tool) } }
    bridge.installStickerTools(agentCtx, { type: 'group', id: '586424072' })
    return registered
}

test('热重载后旧 send_image 工具闭包走当前这茬 sendImage，而不是已经 stop 的旧 bot', async () => {
    const dir = tempDir()
    try {
        const img = path.join(dir, 'a.png')
        fs.writeFileSync(img, 'x')
        const stickers = { search: () => [], byId: () => null, count: () => 0 }
        const oldSend = async () => { throw new Error('onebot not connected') }
        const oldBridge = new ChatBridge({ on() {} }, () => ({}), { stickers, sendImage: oldSend })
        const oldTool = registerTools(oldBridge).get('send_image')

        globalThis[OUTBOUND_KEY] = { bot: 'new', sendImage: oldSend }
        try {
            const failed = await oldTool.execute({ path: img, text: '开门迎客' }, {})
            assert.equal(failed.ok, false)
            assert.match(failed.note, /onebot not connected/)

            const calls = []
            // 新一茬插件 apply() 发布当前出站口：新 bot 已连上
            globalThis[OUTBOUND_KEY] = {
                bot: 'new',
                sendImage: async (ref, file, text) => { calls.push({ ref, file, text }); return 123456 },
            }
            const sent = await oldTool.execute({ path: img, text: '开门迎客' }, {})
            assert.equal(sent.ok, true)
            assert.equal(sent.message_id, 123456)
            assert.equal(calls.length, 1)
            assert.equal(calls[0].file, img)
            assert.equal(calls[0].text, '开门迎客')
        }
        finally { delete globalThis[OUTBOUND_KEY] }
    }
    finally { cleanup(dir) }
})

test('send_image 拿不到 message_id 时不再回 ok:true', async () => {
    const dir = tempDir()
    try {
        const img = path.join(dir, 'a.png')
        fs.writeFileSync(img, 'x')
        const stickers = { search: () => [], byId: () => null, count: () => 0 }
        const bridge = new ChatBridge({ on() {} }, () => ({}), { stickers, sendImage: async () => 0 })
        const tool = registerTools(bridge).get('send_image')
        const result = await tool.execute({ path: img }, {})
        assert.equal(result.ok, false)
        assert.match(result.note, /没拿到消息 ID/)
    }
    finally { cleanup(dir) }
})
