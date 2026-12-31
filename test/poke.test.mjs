import test from 'node:test'
import assert from 'node:assert/strict'
import { ChatBridge } from '../lib/chat/chat.mjs'

const REF_GROUP = { type: 'group', id: '20001', name: '测试群' }
const REF_PRIVATE = { type: 'private', id: '10001', name: '主人' }

function install(options = {}, ref = REF_GROUP) {
    const registered = []
    const bridge = new ChatBridge({ on() {} }, () => ({}), options)
    bridge.installPokeTool({ tools: { register(tool) { registered.push(tool) } } }, ref)
    return { tool: registered[0], bridge }
}

test('poke 工具：群聊传 user_id 直接戳指定成员', async () => {
    const pokes = []
    const { tool } = install({ poke: async (ref, userId) => { pokes.push([ref, userId]) } })
    assert.equal(tool.name, 'poke')
    const result = await tool.execute({ user_id: '10001' }, {})
    assert.deepEqual(result, { ok: true, user_id: '10001' })
    assert.deepEqual(pokes, [[REF_GROUP, '10001']])
    const rendered = tool.output.render({}, result)
    assert.match(rendered[0].text, /已戳一戳 10001/)
})

test('poke 工具：群聊不传 user_id 默认戳最近发言的人', async () => {
    const pokes = []
    const { tool } = install({
        poke: async (ref, userId) => { pokes.push(userId) },
        lastSender: () => '10002',
    })
    const result = await tool.execute({}, {})
    assert.deepEqual(result, { ok: true, user_id: '10002' })
    assert.deepEqual(pokes, ['10002'])
})

test('poke 工具：群里还没有发言记录时提示传 user_id', async () => {
    let called = false
    const { tool } = install({ poke: async () => { called = true }, lastSender: () => '' })
    const result = await tool.execute({}, {})
    assert.equal(result.ok, false)
    assert.match(result.note, /还没有发言记录/)
    assert.equal(called, false)
})

test('poke 工具：私聊忽略 user_id，戳对方', async () => {
    const pokes = []
    const { tool } = install({ poke: async (ref, userId) => { pokes.push([ref, userId]) } }, REF_PRIVATE)
    const result = await tool.execute({ user_id: '99999' }, {})
    assert.deepEqual(result, { ok: true, user_id: '10001' })
    assert.deepEqual(pokes, [[REF_PRIVATE, '10001']])
})

test('poke 工具：user_id 无效或渠道不支持时返回失败', async () => {
    const { tool } = install({ poke: async () => {} })
    const bad = await tool.execute({ user_id: 'abc' }, {})
    assert.equal(bad.ok, false)
    assert.match(bad.note, /无效/)

    const none = await install({ poke: null }).tool.execute({ user_id: '10001' }, {})
    assert.equal(none.ok, false)
    assert.match(none.note, /不支持/)
})

test('poke 工具：上游报错时原样带出失败原因，不吞掉', async () => {
    const { tool } = install({ poke: async () => { throw new Error('retcode 1404') } })
    const result = await tool.execute({ user_id: '10001' }, {})
    assert.equal(result.ok, false)
    assert.equal(result.note, 'retcode 1404')
})
