import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { buildMarkdownHtml, paginateBlocks, renderMarkdownImages, resolveBrowserPath, DEFAULT_WIDTH, DEFAULT_MAX_PAGE_HEIGHT } from '../lib/render.mjs'
import { splitLines } from '../index.js'

function pngSize(bytes) {
    assert.ok(bytes.length > 24, 'PNG 太短')
    assert.equal(bytes.readUInt32BE(0), 0x89504e47)
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

test('buildMarkdownHtml 用 markdown 引擎渲染标题、表格、粗体与代码，并转义原始 HTML', () => {
    const html = buildMarkdownHtml('# 标题\n\n**重点** 与 `code`\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n<script>alert(1)</script>')
    assert.match(html, /<article class="md-page">/)
    assert.match(html, /<h1>标题<\/h1>/)
    assert.match(html, /<strong>重点<\/strong>/)
    assert.match(html, /<code>code<\/code>/)
    assert.match(html, /<table>/)
    assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
    assert.ok(!html.includes('<script>alert'))
    assert.match(html, new RegExp(`width: ${DEFAULT_WIDTH}px`))
})

test('buildMarkdownHtml 支持浅色/深色两套主题与正文字号，未知主题回退浅色', () => {
    const light = buildMarkdownHtml('# 标题', { theme: 'light' })
    const dark = buildMarkdownHtml('# 标题', { theme: 'dark' })
    assert.match(light, /data-theme="light"/)
    assert.match(light, /background: #ffffff/)
    assert.match(dark, /data-theme="dark"/)
    assert.match(dark, /background: #0d1117/)
    assert.match(dark, /color: #e6edf3/)
    assert.ok(!dark.includes('background: #ffffff'))
    assert.equal(buildMarkdownHtml('# 标题', { theme: 'weird' }), light)
    const big = buildMarkdownHtml('# 标题', { fontSize: 30 })
    assert.match(big, /font-size: 30px/)
    assert.match(buildMarkdownHtml('# 标题', { fontSize: 999 }), /font-size: 40px/)
})

test('paginateBlocks 按块切页，不超页高', () => {
    const blocks = []
    let y = 40
    for (let i = 0; i < 30; i += 1) {
        blocks.push({ top: y, bottom: y + 90 })
        y += 110
    }
    const pages = paginateBlocks(blocks, y, 600)
    assert.ok(pages.length >= 5)
    for (const page of pages) {
        assert.ok(page.top >= 0)
        assert.ok(page.height <= 600 + 1, `页高 ${page.height} 超出`)
    }
    assert.equal(pages[0].top, 0)
})

test('paginateBlocks 超长单块按页高切片', () => {
    const pages = paginateBlocks([{ top: 40, bottom: 40 + 2500 }], 40 + 2600, 600)
    assert.equal(pages.length, 5)
    for (const page of pages) assert.ok(page.height <= 600)
})

test('splitLines 按行切分，超长行按宽度切', () => {
    assert.deepEqual(splitLines('a\n\n b \nc', 10), ['a', 'b', 'c'])
    const long = 'x'.repeat(25)
    assert.deepEqual(splitLines(long, 10), ['x'.repeat(10), 'x'.repeat(10), 'x'.repeat(5)])
    assert.deepEqual(splitLines('   ', 10), [])
})

function sampleMarkdown() {
    const sections = []
    for (let i = 1; i <= 6; i += 1) {
        sections.push([
            `## 第 ${i} 节 测试标题`,
            '',
            '这是一段正文，用来检查中文渲染与分页是否正常。**加粗内容**和`行内代码`应当被正确渲染。',
            '',
            '- 列表项一：中文文字需要足够大的像素才看得清',
            '- 列表项二：QQ 会压缩过大的图片',
            '',
            '| 列一 | 列二 |',
            '|---|---|',
            `| 值 ${i} | 数据 ${i} |`,
            '',
            '```js',
            `const page = ${i}`,
            'console.log(page)',
            '```',
        ].join('\n'))
    }
    return sections.join('\n\n')
}

test('renderMarkdownImages 真机渲染：多页 PNG、宽度固定、每张高度受控', async (t) => {
    const browserPath = resolveBrowserPath()
    if (!browserPath) return t.skip('本机没有找到 Chrome / Edge')
    const outputDir = await mkdtemp(path.join(os.tmpdir(), 'dsh-qq-render-test-'))
    try {
        const files = await renderMarkdownImages(sampleMarkdown(), { outputDir, timeoutMs: 30000 })
        assert.ok(files.length >= 2, `应切成多张，实际 ${files.length}`)
        for (const file of files) {
            const bytes = await readFile(file)
            const size = pngSize(bytes)
            assert.equal(size.width, DEFAULT_WIDTH)
            assert.ok(size.height <= DEFAULT_MAX_PAGE_HEIGHT + 80, `第 ${file} 高 ${size.height}`)
            const info = await stat(file)
            assert.ok(info.size > 5000, 'PNG 内容过小')
        }
        // 失败路径：浏览器路径不存在时报错并清理
        await assert.rejects(() => renderMarkdownImages('# hi', { outputDir, browserPath: path.join(outputDir, 'nope.exe') }))
    } finally {
        await rm(outputDir, { recursive: true, force: true })
    }
})
