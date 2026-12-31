import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { buildMarkdownHtml, normalizeWidth, paginateBlocks, paginateByHeadings, renderMarkdownImages, resolveBrowserPath, DEFAULT_WIDTH, DEFAULT_MAX_PAGE_HEIGHT } from '../lib/render.mjs'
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

test('paginateByHeadings 按标题整节打包，不在节中间断开', () => {
    // h1 大标题 + 导语，后面三个 h2 章节（高度 340 / 500 / 380），页高 800
    const blocks = [
        { top: 0, bottom: 40, heading: 1 },
        { top: 40, bottom: 100, heading: 0 },
        { top: 140, bottom: 180, heading: 2 },
        { top: 180, bottom: 480, heading: 0 },
        { top: 500, bottom: 540, heading: 2 },
        { top: 540, bottom: 1000, heading: 0 },
        { top: 1020, bottom: 1060, heading: 2 },
        { top: 1060, bottom: 1400, heading: 0 },
    ]
    const pages = paginateByHeadings(blocks, 1400, 800)
    assert.equal(pages.length, 3)
    // 第一张：大标题 + 导语 + 第一个 h2 章节
    assert.equal(pages[0].top, 0)
    assert.ok(pages[0].top + pages[0].height >= 480 && pages[0].top + pages[0].height < 500)
    // 第二张从第二个 h2 标题处（含标题上边距）开始，完整含到 1000
    assert.ok(pages[1].top <= 500 && pages[1].top > 440, `第二页起点 ${pages[1].top}`)
    assert.ok(pages[1].top + pages[1].height >= 1000 && pages[1].top + pages[1].height < 1020)
    // 第三张从第三个 h2 开始，一直到页面底部
    assert.ok(pages[2].top <= 1020 && pages[2].top > 960)
    assert.equal(pages[2].top + pages[2].height, 1400)
})

test('paginateByHeadings 单节本身超过页高时退回按块拆并切片', () => {
    const blocks = [
        { top: 0, bottom: 40, heading: 2 },
        { top: 40, bottom: 40 + 2500, heading: 0 },
        { top: 2600, bottom: 2640, heading: 2 },
        { top: 2640, bottom: 2900, heading: 0 },
    ]
    const pages = paginateByHeadings(blocks, 3000, 600)
    assert.ok(pages.length >= 5)
    for (const page of pages) assert.ok(page.height <= 602, `页高 ${page.height}`)
    assert.equal(pages[0].top, 0)
})

test('paginateByHeadings 没有标题时等价于按块分页，normalizeWidth 夹在 480–2400', () => {
    const blocks = [{ top: 40, bottom: 200 }, { top: 220, bottom: 500 }, { top: 520, bottom: 780 }]
    assert.deepEqual(paginateByHeadings(blocks, 800, 400), paginateBlocks(blocks, 800, 400))
    assert.equal(normalizeWidth(undefined), DEFAULT_WIDTH)
    assert.equal(normalizeWidth(100), 480)
    assert.equal(normalizeWidth(5000), 2400)
    assert.equal(normalizeWidth(1200), 1200)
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

test('renderMarkdownImages 关闭分页时整篇渲染成一张长图', async (t) => {
    const browserPath = resolveBrowserPath()
    if (!browserPath) return t.skip('本机没有找到 Chrome / Edge')
    const outputDir = await mkdtemp(path.join(os.tmpdir(), 'dsh-qq-render-test-'))
    try {
        const files = await renderMarkdownImages(sampleMarkdown(), { outputDir, maxPageHeight: 400, paginate: false, timeoutMs: 30000 })
        assert.equal(files.length, 1)
        const size = pngSize(await readFile(files[0]))
        assert.equal(size.width, DEFAULT_WIDTH)
        assert.ok(size.height > 800, `整篇长图应比页高 400 高得多，实际 ${size.height}`)
    } finally {
        await rm(outputDir, { recursive: true, force: true })
    }
})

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
