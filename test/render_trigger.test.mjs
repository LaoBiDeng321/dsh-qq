import test from 'node:test'
import assert from 'node:assert/strict'
import { hasMarkdownBlock, hasMarkdownCodeBlock, hasMarkdownList, hasMarkdownTable } from '../lib/chat/render_trigger.mjs'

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

test('识别行首的 Markdown 表格', () => {
    assert.equal(hasMarkdownTable('| 名称 | 状态 |\n| --- | --- |\n| 会话 | 正常 |'), true)
    assert.equal(hasMarkdownTable('名称 | 状态\n--- | ---\n会话 | 正常'), true)
    assert.equal(hasMarkdownTable('| 名称 | 状态 |\n| :--- | ---: |\n| 会话 | 正常 |'), true)
    assert.equal(hasMarkdownTable('| 单列 |\n| --- |'), true)
    assert.equal(hasMarkdownTable('| 含竖线 | 说明 |\n| --- | --- |\n| A\\|B | 转义 |'), true)
})

test('普通竖线文本和表格分隔符不完整的行不算表格', () => {
    assert.equal(hasMarkdownTable('A | B 是选项，没有分隔行'), false)
    assert.equal(hasMarkdownTable('| 名称 | 状态 |\n| 会话 | 正常 |'), false)
    assert.equal(hasMarkdownTable('| 名称 | 状态 |\n| --- | 不是分隔符 |'), false)
    assert.equal(hasMarkdownTable('| 名称 | 状态 |\n| --- |'), false)
    assert.equal(hasMarkdownTable('普通文字\n---\n普通文字'), false)
    assert.equal(hasMarkdownTable('普通文字'), false)
    assert.equal(hasMarkdownTable(null), false)
})

test('围栏代码块内的表格不算表格', () => {
    assert.equal(hasMarkdownTable('```\n| 名称 | 状态 |\n| --- | --- |\n```'), false)
    assert.equal(hasMarkdownTable('```\n| 名称 | 状态 |\n| --- | --- |\n```\n| 名称 | 状态 |\n| --- | --- |'), true)
})

test('识别```和~~~围栏代码块，包括未闭合的', () => {
    assert.equal(hasMarkdownCodeBlock('```js\nconst x = 1\n```'), true)
    assert.equal(hasMarkdownCodeBlock('~~~bash\necho hi\n~~~'), true)
    assert.equal(hasMarkdownCodeBlock('```\n未闭合'), true)
    assert.equal(hasMarkdownCodeBlock('````\n```\n四反引号块\n````'), true)
})

test('行内代码、加粗、斜体不触发块级识别', () => {
    const inlineCases = [
        '用 `npm test` 就能跑。',
        '行内代码 ```code``` 不算代码块。',
        '```code``` 是同一行闭合的行内代码。',
        '**加粗** 和 *斜体* 保持普通文本。',
        '__加粗__ 和 _斜体_ 也保持普通文本。',
    ]
    for (const markdown of inlineCases) {
        assert.equal(hasMarkdownBlock(markdown), false, markdown)
        assert.equal(hasMarkdownCodeBlock(markdown), false, markdown)
        assert.equal(hasMarkdownTable(markdown), false, markdown)
        assert.equal(hasMarkdownList(markdown), false, markdown)
    }
})

test('块级识别汇总列表、表格和代码块', () => {
    assert.equal(hasMarkdownBlock('- 一项'), true)
    assert.equal(hasMarkdownBlock('| A | B |\n| --- | --- |\n| 1 | 2 |'), true)
    assert.equal(hasMarkdownBlock('```\ncode\n```'), true)
    assert.equal(hasMarkdownBlock('普通短文本。'), false)
})
