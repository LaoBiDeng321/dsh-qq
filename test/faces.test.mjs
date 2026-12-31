import assert from 'node:assert/strict'
import test from 'node:test'

import {
    FACE_ALIASES,
    FACE_NAMES,
    faceId,
    faceName,
    faceSafeCut,
    faceText,
    splitFaceTokens,
    toOneBotMessage,
} from '../lib/qq/faces.mjs'
import { OneBot } from '../lib/qq/onebot.mjs'
import { toPlainText } from '../lib/qq/plain.mjs'
import { renderMessage, segmentText } from '../index.js'

function chunkFaceSafe(line, size) {
    const parts = []
    let rest = line
    while (rest !== '') {
        const cut = faceSafeCut(rest, size)
        assert.ok(cut > 0, 'faceSafeCut must always make progress')
        parts.push(rest.slice(0, cut))
        rest = rest.slice(cut)
    }
    return parts
}

function tokenText(message) {
    if (typeof message === 'string') return message
    return message.map(segment => (segment.type === 'face' ? `[${faceName(segment.data.id)}]` : segment.data.text)).join('')
}

test('目录包含 294 个数字表情，名称与别名都能反查', () => {
    assert.equal(Object.keys(FACE_NAMES).length, 294)
    assert.equal(faceText(264), '[捂脸]')
    assert.equal(faceText('264'), '[捂脸]')
    assert.equal(faceText(15), '[难过]')
    assert.equal(faceText(0), '[惊讶]')
    assert.equal(faceText(999999), '[表情999999]')
    assert.equal(faceText(undefined), '[表情]')

    assert.equal(faceId('捂脸'), 264)
    assert.equal(faceId(' doge '), 179)
    assert.equal(faceId('DOGE'), 179)
    assert.equal(faceId('难过'), 15)
    assert.equal(faceId('龙年'), 392)
    assert.equal(faceId('龙年大吉'), 392)
    assert.equal(faceId('过年'), 463)
    assert.equal(faceId('红包'), 465)
    assert.equal(faceId('不存在的表情'), null)
    assert.equal(faceId(''), null)

    // 同名条目出站取较小的经典 ID；别名不能覆盖 canonical 名称。
    assert.equal(faceId('微笑'), 14)
    assert.equal(faceId('害羞'), 6)
    assert.equal(faceId('坏笑'), 101)
    assert.equal(faceName(452), '微笑')
    assert.equal(faceName(455), '害羞')
})

test('每个目录名称都能找到编号，别名都有对应名称', () => {
    const firstIdByName = new Map()
    for (const [id, name] of Object.entries(FACE_NAMES)) {
        const numeric = Number(id)
        if (!firstIdByName.has(name)) firstIdByName.set(name, numeric)
        assert.equal(typeof name, 'string')
        assert.ok(name.length > 0)
    }
    for (const [name, id] of firstIdByName) {
        assert.equal(faceId(name), id, name)
    }
    for (const [id, aliases] of Object.entries(FACE_ALIASES)) {
        assert.ok(Object.hasOwn(FACE_NAMES, id))
        for (const alias of aliases) {
            assert.equal(faceId(alias), Number(id), alias)
        }
    }
})

test('文本转 OneBot 消息：只有目录内表情才转段', () => {
    const plain = '这是普通文本 [未知标记] 和 [表情15]'
    assert.equal(toOneBotMessage(plain), plain)
    assert.equal(toOneBotMessage('[不存在的表情]'), '[不存在的表情]')
    assert.equal(toOneBotMessage(''), '')
    assert.equal(toOneBotMessage(null), null)

    const message = toOneBotMessage('你好[捂脸]！[doge]')
    assert.deepEqual(message, [
        { type: 'text', data: { text: '你好' } },
        { type: 'face', data: { id: '264' } },
        { type: 'text', data: { text: '！' } },
        { type: 'face', data: { id: '179' } },
    ])
    assert.deepEqual(toOneBotMessage('[过年]'), [{ type: 'face', data: { id: '463' } }])
    assert.deepEqual(toOneBotMessage('abc[害羞]'), [
        { type: 'text', data: { text: 'abc' } },
        { type: 'face', data: { id: '6' } },
    ])
    assert.equal(toPlainText('你好[捂脸]！[doge]'), '你好[捂脸]！[doge]')
})

test('超级表情与文字混排时降级为小表情，单独发送仍保留大表情', () => {
    // id 5（流泪）在 SnowLuma 目录里是超级表情；id 264（捂脸）是普通小黄脸。
    const mixed = toOneBotMessage('哈哈[流泪]')
    assert.deepEqual(mixed, [
        { type: 'text', data: { text: '哈哈' } },
        { type: 'face', data: { id: '5', large: false } },
    ])
    assert.deepEqual(toOneBotMessage('[流泪]'), [{ type: 'face', data: { id: '5' } }])
    assert.deepEqual(toOneBotMessage('[流泪][干饭]'), [
        { type: 'face', data: { id: '5' } },
        { type: 'face', data: { id: '475' } },
    ])

    const small = toOneBotMessage('哈哈[捂脸]')
    assert.deepEqual(small, [
        { type: 'text', data: { text: '哈哈' } },
        { type: 'face', data: { id: '264' } },
    ])
})

test('未知方括号与相邻标记不会让表情被吞掉或拆坏', () => {
    const text = '[未知][捂脸][doge][未知二][过年]'
    const tokens = splitFaceTokens(text)
    assert.equal(tokens.map(token => token.text).join(''), text)
    assert.deepEqual(tokens, [
        { type: 'text', text: '[未知]' },
        { type: 'face', id: 264, name: '捂脸', text: '[捂脸]' },
        { type: 'face', id: 179, name: 'doge', text: '[doge]' },
        { type: 'text', text: '[未知二]' },
        { type: 'face', id: 463, name: '新年快乐', text: '[过年]' },
    ])
    assert.equal(tokenText(toOneBotMessage(text)), '[未知][捂脸][doge][未知二][新年快乐]')
})

test('Markdown 清洗不会吞掉相邻的 QQ 表情标记', () => {
    const text = '那感情好，我试试——[捂脸][微笑][doge] 这几个能正常显示成小黄脸吗？'
    const plain = toPlainText(text)
    assert.equal(plain, text)
    assert.equal(tokenText(toOneBotMessage(plain)), text)

    // Markdown 链接和普通括号仍然按原来的规则处理。
    assert.equal(toPlainText('[点我](https://example.com)'), '点我 https://example.com')
    assert.equal(toPlainText('[捂脸][普通引用]'), '[捂脸][普通引用]')
})

test('长行切气泡不把 [表情名] 拆成两半', () => {
    assert.equal(faceSafeCut('没有表情的长句子', 3), 3)
    assert.equal(faceSafeCut('[捂脸][doge]', 6), 4)
    assert.equal(faceSafeCut('[捂脸]', 2), 4)
    assert.equal(faceSafeCut('abc', 10), 3)

    const line = '前面的话[捂脸][doge]后面的话[过年]结尾'
    for (const size of [1, 2, 3, 4, 5, 6, 7, 8, 9, 12, 20]) {
        const parts = chunkFaceSafe(line, size)
        assert.equal(parts.join(''), line)
        let faces = 0
        for (const part of parts) {
            assert.equal((part.match(/\[/g) ?? []).length, (part.match(/\]/g) ?? []).length, `size=${size} 的块 ${part}`)
            faces += splitFaceTokens(part).filter(token => token.type === 'face').length
        }
        assert.equal(faces, 3, `size=${size} 应完整保留 3 枚表情`)
    }
})

test('OneBot 群聊和私聊发送都会把已知表情转成 face 段', async () => {
    const bot = new OneBot({ url: 'ws://unused', botUin: 1 })
    bot.call = async (action, params) => ({ action, params })

    const plain = await bot.sendGroup(123, '普通消息')
    assert.equal(plain.action, 'send_group_msg')
    assert.equal(plain.params.message, '普通消息')

    const group = await bot.sendGroup(123, '你好[捂脸]')
    assert.deepEqual(group.params.message, [
        { type: 'text', data: { text: '你好' } },
        { type: 'face', data: { id: '264' } },
    ])

    const priv = await bot.send({ type: 'private', id: 456 }, '[doge]')
    assert.equal(priv.action, 'send_private_msg')
    assert.deepEqual(priv.params.message, [{ type: 'face', data: { id: '179' } }])

    const unknown = await bot.sendGroup(123, '[不是表情]')
    assert.equal(unknown.params.message, '[不是表情]')
})

test('入站 face 段渲染成文字表情，未知 ID 回退', () => {
    assert.equal(segmentText({ type: 'face', data: { id: 264 } }, 1), '[捂脸]')
    assert.equal(segmentText({ type: 'face', data: { id: '15' } }, 1), '[难过]')
    assert.equal(segmentText({ type: 'face', data: { id: 999999 } }, 1), '[表情999999]')
    assert.equal(
        renderMessage([
            { type: 'text', data: { text: '你好' } },
            { type: 'face', data: { id: 264 } },
            { type: 'face', data: { id: 179 } },
        ], 1),
        '你好[捂脸][doge]',
    )
})
