import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ChatBridge, OUTBOUND_KEY } from '../lib/chat/chat.mjs'
import { createOutbound } from '../lib/chat/outbound.mjs'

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

function listOutbound({ reply = {}, render = {} } = {}) {
    const dir = tempDir()
    const imageFile = path.join(dir, 'rendered.png')
    fs.writeFileSync(imageFile, 'fake-png')
    const renders = []
    const sent = []
    const calls = []
    const knobs = {
        reply: { chunkChars: 1200, maxBubbles: 3, plainMarkdown: false, ...reply },
        render: { theme: 'light', width: 820, maxPageHeight: 1100, fontSize: 24, paginate: true, paginateMode: 'strict', ...render },
    }
    const outbound = createOutbound({
        bot: {
            send: async (ref, text) => { sent.push(text) },
            call: async (action, params) => {
                calls.push({ action, params })
                return { message_id: calls.length }
            },
        },
        stateDir: dir,
        knobsFor: () => knobs,
        renderImage: async (markdown, options) => {
            renders.push({ markdown, options })
            return [imageFile]
        },
    })
    return { dir, imageFile, renders, sent, calls, knobs, outbound }
}

test('短有序/无序列表无论分成几条消息都整段渲染为图片发送', async () => {
    const cases = [
        '- 第一点：浏览器里看一眼\n- 第二点：再去回复消息',
        '1. 第一步\n2. 第二步\n3. 第三步',
        '1、先整理笔记\n2、再核对交接',
    ]
    for (const markdown of cases) {
        const s = listOutbound()
        try {
            await s.outbound.deliver({ type: 'private', id: '10001' }, markdown)
            assert.equal(s.renders.length, 1)
            assert.equal(s.renders[0].markdown, markdown)
            assert.equal(s.sent.length, 0, '命中列表后不应再发文字气泡')
            assert.equal(s.calls.length, 1)
            assert.equal(s.calls[0].action, 'send_private_msg')
            assert.equal(s.calls[0].params.message[0].type, 'image')
        }
        finally { cleanup(s.dir) }
    }
})

test('普通短文本照常走文字气泡，不走图片渲染', async () => {
    const s = listOutbound()
    try {
        await s.outbound.deliver({ type: 'private', id: '10001' }, '刚重启完，一切正常。\n有别的需要再告诉我。')
        assert.equal(s.renders.length, 0)
        assert.equal(s.calls.length, 0)
        assert.equal(s.sent.length, 2)
    }
    finally { cleanup(s.dir) }
})

test('plainMarkdown 开启时列表仍走纯文本，不渲染图片', async () => {
    const s = listOutbound({ reply: { plainMarkdown: true } })
    try {
        await s.outbound.deliver({ type: 'private', id: '10001' }, '- 第一点\n- 第二点')
        assert.equal(s.renders.length, 0)
        assert.equal(s.calls.length, 0)
        assert.equal(s.sent.length, 2)
    }
    finally { cleanup(s.dir) }
})

test('代码块直接触发图片渲染，单条也转图', async () => {
    const s = listOutbound({ reply: { maxBubbles: 10 } })
    try {
        const markdown = '```\n- 代码内容\n1. 代码序号\n```'
        await s.outbound.deliver({ type: 'private', id: '10001' }, markdown)
        assert.equal(s.renders.length, 1)
        assert.equal(s.renders[0].markdown, markdown)
        assert.equal(s.sent.length, 0)
        assert.equal(s.calls.length, 1)
        assert.equal(s.calls[0].params.message[0].type, 'image')
    }
    finally { cleanup(s.dir) }
})

test('表格直接触发图片渲染，短表格也转图', async () => {
    const cases = [
        '| 名称 | 状态 |\n| --- | --- |\n| 会话 | 正常 |',
        '名称 | 状态\n--- | ---\n会话 | 正常',
        '| 名称 | 状态 |\n| :--- | ---: |\n| 会话 | 正常 |',
    ]
    for (const markdown of cases) {
        const s = listOutbound({ reply: { maxBubbles: 10 } })
        try {
            await s.outbound.deliver({ type: 'private', id: '10001' }, markdown)
            assert.equal(s.renders.length, 1)
            assert.equal(s.renders[0].markdown, markdown)
            assert.equal(s.sent.length, 0)
            assert.equal(s.calls.length, 1)
            assert.equal(s.calls[0].params.message[0].type, 'image')
        }
        finally { cleanup(s.dir) }
    }
})

test('行内代码、加粗、斜体保持文字气泡，不渲染图片', async () => {
    const cases = [
        '用 `npm test` 就能跑。',
        '行内代码 ```code``` 不算代码块。',
        '**加粗** 和 *斜体* 保持文字气泡。',
        '__加粗__ 和 _斜体_ 也保持文字气泡。',
    ]
    for (const markdown of cases) {
        const s = listOutbound({ reply: { maxBubbles: 10 } })
        try {
            await s.outbound.deliver({ type: 'private', id: '10001' }, markdown)
            assert.equal(s.renders.length, 0, markdown)
            assert.equal(s.calls.length, 0, markdown)
            assert.equal(s.sent.length, 1, markdown)
        }
        finally { cleanup(s.dir) }
    }
})

test('不含列表但分块数超过 maxBubbles 的长回复仍按原规则渲染图片', async () => {
    const s = listOutbound()
    try {
        await s.outbound.deliver({ type: 'private', id: '10001' }, '第一行\n第二行\n第三行\n第四行')
        assert.equal(s.renders.length, 1)
        assert.equal(s.sent.length, 0)
        assert.equal(s.calls.length, 1)
    }
    finally { cleanup(s.dir) }
})
