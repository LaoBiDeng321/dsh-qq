import test from 'node:test'
import assert from 'node:assert/strict'
import { hasMarkdownList } from '../lib/chat/render_trigger.mjs'

test('识别行首有序列表', () => {
    assert.equal(hasMarkdownList('1. 第一点\n2. 第二点\n3. 第三点'), true)
    assert.equal(hasMarkdownList('1、第一点\n2、第二点'), true)
    assert.equal(hasMarkdownList('1) 第一步\n2) 第二步'), true)
    assert.equal(hasMarkdownList('1）第一步\n2）第二步'), true)
    assert.equal(hasMarkdownList('  1. 缩进两格的有序项'), true)
})

test('识别行首无序列表与常见圆点', () => {
    assert.equal(hasMarkdownList('- **受影响会话**：只有 QQ 会话'), true)
    assert.equal(hasMarkdownList('* 一句话'), true)
    assert.equal(hasMarkdownList('+ 一句话'), true)
    assert.equal(hasMarkdownList('• 一个点开头，后面是一句话'), true)
    assert.equal(hasMarkdownList('· 一句话'), true)
    assert.equal(hasMarkdownList('- 只有一条列表项也会触发'), true)
})

test('普通文本、小数、版本号和破折号不算列表', () => {
    assert.equal(hasMarkdownList('刚重启完，一切正常。'), false)
    assert.equal(hasMarkdownList('增长 1.5 倍，当前版本 1.2.3。'), false)
    assert.equal(hasMarkdownList('1.5 不是有序列表\n2.5 也不是'), false)
    assert.equal(hasMarkdownList('—— 这是破折号开头的普通句子'), false)
    assert.equal(hasMarkdownList('第一点：行内 1. 不算\n第二点：行内 - 也不算'), false)
    assert.equal(hasMarkdownList(''), false)
    assert.equal(hasMarkdownList(null), false)
})

test('围栏代码块里的列表标记不算，代码块之后的列表仍会识别', () => {
    assert.equal(hasMarkdownList('```js\n- 代码里的减号\n1. 代码里的序号\n```'), false)
    assert.equal(hasMarkdownList('~~~\n- 代码里的减号\n~~~\n普通文字'), false)
    assert.equal(hasMarkdownList('```\n- 代码\n```\n- 真正的列表项'), true)
    assert.equal(hasMarkdownList('````\n```\n- 仍在代码块里\n```\n````'), false)
    assert.equal(hasMarkdownList('```\n- 未闭合的代码块'), false)
})
