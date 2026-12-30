import assert from 'node:assert/strict'
import test from 'node:test'
import { chunksOf } from '../index.js'

test('不超过气泡上限时保持逐条发送', () => {
    assert.deepEqual(chunksOf('一\n二\n三', 1200, 5), ['一', '二', '三'])
})

test('超过气泡上限时合并成一条，不丢内容', () => {
    const lines = ['1', '2', '3', '4', '5', '6', '7'].map(x => `第${x}段`)
    const out = chunksOf(lines.join('\n'), 1200, 5)
    assert.equal(out.length, 1)
    assert.equal(out[0], lines.join('\n'))
})

test('合并后过长时按安全长度继续切，不丢内容', () => {
    const lines = Array.from({ length: 6 }, (_, i) => `第${i + 1}段 ` + '字'.repeat(700))
    const input = lines.join('\n')
    const out = chunksOf(input, 1200, 5)
    assert.ok(out.length >= 2)
    assert.ok(out.every(part => part.length <= 3500))
    assert.equal(out.join('\n'), input)
})
