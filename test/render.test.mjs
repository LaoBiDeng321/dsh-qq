import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { inflateSync } from 'node:zlib'
import { buildMarkdownHtml, normalizeTheme, normalizeWidth, paginateBlocks, paginateByHeadings, renderMarkdownImages, resolveBrowserPath, resolveTheme, DEFAULT_WIDTH, DEFAULT_MAX_PAGE_HEIGHT, PAGE_PADDING } from '../lib/render/render.mjs'
import { CdpConnection, launchBrowser, removeDirWithRetry } from '../lib/render/render_browser.mjs'
import { splitLines } from '../index.js'

function pngSize(bytes) {
    assert.ok(bytes.length > 24, 'PNG 太短')
    assert.equal(bytes.readUInt32BE(0), 0x89504e47)
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

/** 解码 Chrome 输出的 8 位 RGB/RGBA PNG，供像素级留白断言使用。 */
function pngPixels(bytes) {
    let offset = 8
    let width = 0
    let height = 0
    let colorType = 0
    const idat = []
    while (offset < bytes.length) {
        const length = bytes.readUInt32BE(offset)
        const type = bytes.toString('ascii', offset + 4, offset + 8)
        const data = bytes.subarray(offset + 8, offset + 8 + length)
        if (type === 'IHDR') {
            width = data.readUInt32BE(0)
            height = data.readUInt32BE(4)
            assert.equal(data[8], 8, '只支持 8 位 PNG')
            colorType = data[9]
            assert.equal(data[12], 0, '只支持非交错 PNG')
        } else if (type === 'IDAT') {
            idat.push(data)
        }
        offset += length + 12
    }
    const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 0
    assert.ok(channels > 0, `不支持的 PNG 颜色类型 ${colorType}`)
    const raw = inflateSync(Buffer.concat(idat))
    const stride = width * channels
    const out = Buffer.alloc(stride * height)
    const paeth = (a, b, c) => {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
    }
    for (let y = 0; y < height; y += 1) {
        const filter = raw[y * (stride + 1)]
        for (let x = 0; x < stride; x += 1) {
            const value = raw[y * (stride + 1) + 1 + x]
            const left = x >= channels ? out[y * stride + x - channels] : 0
            const above = y > 0 ? out[(y - 1) * stride + x] : 0
            const upperLeft = x >= channels && y > 0 ? out[(y - 1) * stride + x - channels] : 0
            const pred = filter === 0 ? 0
                : filter === 1 ? left
                    : filter === 2 ? above
                        : filter === 3 ? Math.floor((left + above) / 2)
                            : paeth(left, above, upperLeft)
            out[y * stride + x] = (value + pred) & 0xff
        }
    }
    return {
        width,
        height,
        pixel(x, y) {
            const start = y * stride + x * channels
            return out.subarray(start, start + 3).toString('hex')
        },
    }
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
    assert.match(html, new RegExp(`padding: 0 ${PAGE_PADDING}px;`))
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
    assert.equal(normalizeTheme('system'), 'system')
    assert.equal(resolveTheme('system', false), 'light')
    assert.equal(resolveTheme('system', true), 'dark')
    assert.equal(buildMarkdownHtml('# 标题', { theme: 'system' }), light)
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

test('paginateByHeadings 三棵一级子树都放得下时各自独占一张，不把相邻子树拼页', () => {
    const blocks = [
        { top: 0, bottom: 30, heading: 1 },
        { top: 30, bottom: 190, heading: 0 },
        { top: 210, bottom: 240, heading: 1 },
        { top: 240, bottom: 400, heading: 0 },
        { top: 420, bottom: 450, heading: 1 },
        { top: 450, bottom: 610, heading: 0 },
    ]
    // 整份 650 超出一页 500，但前两棵加起来只有 410；按树规则仍是一棵一级子树一张。
    const pages = paginateByHeadings(blocks, 650, 500)
    assert.deepEqual(pages, [
        { top: 0, height: 200 },
        { top: 200, height: 210 },
        { top: 410, height: 240 },
    ])
})

test('paginateByHeadings 超高的第二棵一级子树拆成两棵二级子树，父标题跟随第一棵', () => {
    const blocks = [
        { top: 0, bottom: 30, heading: 1 },
        { top: 30, bottom: 130, heading: 0 },
        { top: 150, bottom: 180, heading: 1 },
        { top: 180, bottom: 210, heading: 2 },
        { top: 210, bottom: 400, heading: 0 },
        { top: 420, bottom: 450, heading: 2 },
        { top: 450, bottom: 650, heading: 0 },
        { top: 670, bottom: 700, heading: 1 },
        { top: 700, bottom: 800, heading: 0 },
    ]
    const pages = paginateByHeadings(blocks, 840, 400)
    assert.deepEqual(pages, [
        { top: 0, height: 140 },
        { top: 140, height: 270 },
        { top: 410, height: 250 },
        { top: 660, height: 180 },
    ])
})

test('paginateByHeadings 三级标题逐层下钻，父标题与导语跟随第一棵子子树', () => {
    const blocks = [
        { top: 0, bottom: 20, heading: 1 },
        { top: 20, bottom: 60, heading: 0 },
        { top: 80, bottom: 100, heading: 2 },
        { top: 120, bottom: 140, heading: 3 },
        { top: 140, bottom: 260, heading: 0 },
        { top: 280, bottom: 300, heading: 3 },
        { top: 300, bottom: 420, heading: 0 },
    ]
    const pages = paginateByHeadings(blocks, 460, 300)
    assert.deepEqual(pages, [
        { top: 0, height: 270 },
        { top: 270, height: 190 },
    ])
})

test('paginateByHeadings 父标题导语与第一棵子子树合放超页时各自完整成页', () => {
    const blocks = [
        { top: 0, bottom: 40, heading: 1 },
        { top: 40, bottom: 180, heading: 0 },
        { top: 200, bottom: 230, heading: 2 },
        { top: 230, bottom: 330, heading: 0 },
    ]
    const pages = paginateByHeadings(blocks, 370, 200)
    assert.deepEqual(pages, [
        { top: 0, height: 190 },
        { top: 190, height: 180 },
    ])
})

test('paginateByHeadings 没有标题时等价于按块分页，normalizeWidth 夹在 480–2400', () => {
    const blocks = [{ top: 40, bottom: 200 }, { top: 220, bottom: 500 }, { top: 520, bottom: 780 }]
    assert.deepEqual(paginateByHeadings(blocks, 800, 400), paginateBlocks(blocks, 800, 400))
    assert.equal(normalizeWidth(undefined), DEFAULT_WIDTH)
    assert.equal(normalizeWidth(100), 480)
    assert.equal(normalizeWidth(5000), 2400)
    assert.equal(normalizeWidth(1200), 1200)
})

test('paginateByHeadings 无标题长段落按逻辑行换页，不把一句话拆到两张图', () => {
    const logicalLines = Array.from({ length: 10 }, (_, index) => {
        const top = 40 + index * 80
        const bottom = top + 60
        return {
            top,
            bottom,
            children: [{ top: top + 5, bottom: top + 30 }, { top: top + 35, bottom: bottom - 2 }],
        }
    })
    const paragraph = { top: 40, bottom: logicalLines[logicalLines.length - 1].bottom, children: logicalLines }
    const totalHeight = paragraph.bottom + 30
    const pages = paginateByHeadings([paragraph], totalHeight, 300)
    assert.ok(pages.length >= 4)
    let previousBottom = 0
    for (const page of pages) {
        assert.ok(page.height <= 300, `页高 ${page.height} 超出`)
        assert.equal(page.top, previousBottom, '相邻两页必须首尾相接，不能重叠')
        previousBottom = page.top + page.height
    }
    assert.equal(previousBottom, totalHeight)
    for (const line of logicalLines) {
        assert.ok(pages.some(page => page.top <= line.top && page.top + page.height >= line.bottom), '逻辑行被拆开了')
        assert.ok(!pages.some(page => page.top > line.top && page.top < line.bottom), '换页位置落在逻辑行内部')
    }
})

test('paginateByHeadings 超长列表按列表项换页，不拆开单个列表项', () => {
    const items = Array.from({ length: 8 }, (_, index) => {
        const top = 40 + index * 140
        return { top, bottom: top + 120, children: [{ top: top + 10, bottom: top + 50 }, { top: top + 60, bottom: top + 110 }] }
    })
    const list = { top: 40, bottom: items[items.length - 1].bottom, children: items }
    const totalHeight = list.bottom + 40
    const pages = paginateByHeadings([list], totalHeight, 300)
    assert.ok(pages.length >= 4)
    for (const item of items) {
        assert.ok(pages.some(page => page.top <= item.top && page.top + page.height >= item.bottom), '列表项被拆开了')
        assert.ok(!pages.some(page => page.top > item.top && page.top < item.bottom), '换页位置落在列表项内部')
    }
    for (const page of pages) assert.ok(page.height <= 300, `页高 ${page.height} 超出`)
})

test('paginateByHeadings 单个逻辑行仍超过页高时继续拆到视觉行', () => {
    const visualLines = Array.from({ length: 6 }, (_, index) => {
        const top = 40 + index * 100
        return { top, bottom: top + 70 }
    })
    const line = { top: 40, bottom: visualLines[visualLines.length - 1].bottom, children: visualLines }
    const paragraph = { top: 40, bottom: line.bottom, children: [line] }
    const totalHeight = paragraph.bottom + 20
    const pages = paginateByHeadings([paragraph], totalHeight, 300)
    assert.ok(pages.length >= 3)
    for (const visual of visualLines) {
        assert.ok(pages.some(page => page.top <= visual.top && page.top + page.height >= visual.bottom), '视觉行被截断了')
    }
    for (const page of pages) assert.ok(page.height <= 300, `页高 ${page.height} 超出`)
})

test('splitLines 按行切分，超长行按宽度切', () => {
    assert.deepEqual(splitLines('a\n\n b \nc', 10), ['a', 'b', 'c'])
    const long = 'x'.repeat(25)
    assert.deepEqual(splitLines(long, 10), ['x'.repeat(10), 'x'.repeat(10), 'x'.repeat(5)])
    assert.deepEqual(splitLines('   ', 10), [])
})

test('paginateByHeadings 续页顶部带上父标题上下文，合放的第一页不重复', () => {
    const blocks = [
        { top: 40, bottom: 70, heading: 1, text: '父标题' },
        { top: 100, bottom: 130, heading: 2, text: '子标题' },
        { top: 140, bottom: 220, heading: 0 },
        { top: 240, bottom: 320, heading: 0 },
        { top: 340, bottom: 420, heading: 0 },
    ]
    const pages = paginateByHeadings(blocks, 460, 250)
    assert.ok(pages.length >= 2)
    assert.equal(pages[0].context, undefined, '第一页原样保留父标题，不应再叠一份上下文')
    for (const page of pages.slice(1)) {
        assert.deepEqual(page.context, [
            { level: 1, text: '父标题' },
            { level: 2, text: '子标题' },
        ])
        assert.equal(page.height, page.contentHeight + 60)
        assert.ok(page.height <= 250, `页高 ${page.height} 超出`)
    }
})

test('paginateByHeadings 节前先导能合入第一棵树，合不下就作为同级树单独成页', () => {
    const merged_blocks = [
        { top: 0, bottom: 60, heading: 0 },
        { top: 80, bottom: 110, heading: 1, text: '第一章' },
        { top: 120, bottom: 250, heading: 0 },
        { top: 260, bottom: 400, heading: 0 },
    ]
    const merged = paginateByHeadings(merged_blocks, 430, 300)
    assert.ok(merged.length >= 2)
    assert.equal(merged[0].top, 0, '先导应并入第一棵树后从文档顶部开始')
    assert.equal(merged[0].height, 255)
    assert.equal(merged[0].context, undefined)
    assert.ok(merged[0].height >= 250 + 1, '第一页应覆盖先导与第一章的第一段')

    const separate_blocks = [
        { top: 0, bottom: 200, heading: 0 },
        { top: 220, bottom: 250, heading: 1, text: '第一章' },
        { top: 250, bottom: 360, heading: 0 },
        { top: 380, bottom: 480, heading: 0 },
    ]
    const separate = paginateByHeadings(separate_blocks, 520, 300)
    assert.equal(separate[0].top, 0)
    assert.equal(separate[0].height, 210)
    assert.ok(separate[0].top + separate[0].height <= 220, '先导页不能截进第一章标题')
    assert.ok(separate.length >= 3, '先导单独成页，第一章仍需继续分页')
    for (const page of separate.slice(1)) {
        assert.ok(page.top >= 210)
    }
})

test('paginateByHeadings 超高叶子按原子拆分并记录续页标记元数据', () => {
    const content_bottom = page => page.top + (page.contentHeight ?? page.height)
    const code_lines = Array.from({ length: 8 }, (_, index) => {
        const top = 180 + index * 40
        return { top, bottom: top + 30, children: [{ top: top + 6, bottom: top + 24 }] }
    })
    const code = { top: 170, bottom: code_lines[code_lines.length - 1].bottom, kind: 'code', lang: 'js', domIndex: 1, children: code_lines }
    const code_pages = paginateByHeadings([{ top: 40, bottom: 70, heading: 1, text: '代码' }, code], code.bottom + 20, 300)
    assert.ok(code_pages.length >= 2)
    assert.ok(code_pages.slice(1).every(page => page.context[0].text === '代码'))
    assert.ok(code_pages.slice(1).every(page => page.decorations?.[0]?.type === 'code_lang' && page.decorations[0].text === 'js'))
    for (const page of code_pages) assert.ok(page.height <= 300, `代码页高 ${page.height} 超出`)
    for (const line of code_lines) {
        const owner = code_pages.find(page => page.top <= line.top && content_bottom(page) >= line.bottom)
        assert.ok(owner, '代码行被截断')
    }

    const table_rows = Array.from({ length: 10 }, (_, index) => {
        const top = 170 + index * 45
        return { top, bottom: top + 38, kind: 'table_row' }
    })
    const table = { top: 160, bottom: table_rows[table_rows.length - 1].bottom, kind: 'table', domIndex: 1, headerHeight: 40, children: table_rows }
    const table_pages = paginateByHeadings([{ top: 40, bottom: 70, heading: 1, text: '表格' }, table], table.bottom + 20, 300)
    assert.ok(table_pages.length >= 3)
    assert.ok(table_pages.slice(1).every(page => page.decorations?.[0]?.type === 'table_head' && page.decorations[0].height === 40))
    assert.ok(table_pages.slice(1).every(page => page.context[0].text === '表格'))
    for (const row of table_rows) {
        const owner = table_pages.find(page => page.top <= row.top && content_bottom(page) >= row.bottom)
        assert.ok(owner, '表格行被截断')
    }

    const items = Array.from({ length: 8 }, (_, index) => {
        const top = 170 + index * 45
        return { top, bottom: top + 38, kind: 'list_item', listTag: 'ol', ordinal: index + 1 }
    })
    const list = { top: 160, bottom: items[items.length - 1].bottom, kind: 'list', listTag: 'ol', domIndex: 1, children: items }
    const list_pages = paginateByHeadings([{ top: 40, bottom: 70, heading: 1, text: '列表' }, list], list.bottom + 20, 300)
    assert.ok(list_pages.length >= 3)
    assert.ok(list_pages.slice(1).every(page => page.decorations?.[0]?.type === 'list_continue' && page.decorations[0].listTag === 'ol'))
    assert.ok(list_pages.slice(1).every(page => page.decorations[0].ordinal >= 1 && page.decorations[0].ordinal <= 8))
    for (const item of items) {
        const owner = list_pages.find(page => page.top <= item.top && content_bottom(page) >= item.bottom)
        assert.ok(owner, '列表项被截断')
    }
})

test('paginateByHeadings strict 让兄弟子树独占，pack_siblings 贪心拼页且保留父标题', () => {
    const blocks = [
        { top: 0, bottom: 30, heading: 1, text: '组' },
        { top: 40, bottom: 60, heading: 2, text: 'A' },
        { top: 60, bottom: 100, heading: 0 },
        { top: 120, bottom: 140, heading: 2, text: 'B' },
        { top: 140, bottom: 180, heading: 0 },
        { top: 200, bottom: 220, heading: 2, text: 'C' },
        { top: 220, bottom: 300, heading: 0 },
    ]
    const strict = paginateByHeadings(blocks, 320, 250, 'strict')
    const packed = paginateByHeadings(blocks, 320, 250, 'pack_siblings')
    assert.equal(strict.length, 3)
    assert.equal(packed.length, 2)
    assert.equal(packed[0].top, 0)
    assert.equal(packed[0].height, 190)
    assert.equal(packed[0].context, undefined)
    assert.deepEqual(packed[1].context, [{ level: 1, text: '组' }])
    assert.deepEqual(packed[1].decorations, undefined)
    assert.equal(packed[1].top + packed[1].contentHeight, 320)
    for (const page of [...strict, ...packed]) assert.ok(page.height <= 250, `页高 ${page.height} 超出`)
    const normalized = paginateByHeadings(blocks, 320, 250, 'unknown')
    assert.deepEqual(normalized, strict)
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

test('renderMarkdownImages 无标题长文本按完整行分页，每张高度受控', async (t) => {
    const browserPath = resolveBrowserPath()
    if (!browserPath) return t.skip('本机没有找到 Chrome / Edge')
    const outputDir = await mkdtemp(path.join(os.tmpdir(), 'dsh-qq-render-plain-test-'))
    try {
        const markdown = Array.from({ length: 36 }, (_, index) => `第 ${index + 1} 行：没有标题的长文本，每一行都应该完整地留在同一张图片里。`).join('\n')
        const files = await renderMarkdownImages(markdown, { outputDir, maxPageHeight: 400, timeoutMs: 30000 })
        assert.ok(files.length >= 4, `应切成多张，实际 ${files.length}`)
        for (const file of files) {
            const size = pngSize(await readFile(file))
            assert.equal(size.width, DEFAULT_WIDTH)
            assert.ok(size.height <= 400, `第 ${file} 高 ${size.height}`)
        }
    } finally {
        await rm(outputDir, { recursive: true, force: true })
    }
})

test('renderMarkdownImages 每张 PNG 四周按主题色留白，且含留白高度不超上限', async (t) => {
    const browserPath = resolveBrowserPath()
    if (!browserPath) return t.skip('本机没有找到 Chrome / Edge')
    const markdown = Array.from({ length: 14 }, (_, index) => `## 第 ${index + 1} 节\n\n这一节用于检查每张最终图片四周都带主题色留白，正文必须完整留在页面内。`).join('\n\n')
    const themes = [['light', 'ffffff'], ['dark', '0d1117']]
    for (const [theme, background] of themes) {
        const outputDir = await mkdtemp(path.join(os.tmpdir(), `dsh-qq-render-padding-${theme}-`))
        try {
            const files = await renderMarkdownImages(markdown, { outputDir, theme, maxPageHeight: 400, timeoutMs: 30000 })
            assert.ok(files.length >= 2, `${theme} 主题应切成多张，实际 ${files.length}`)
            for (const file of files) {
                const image = pngPixels(await readFile(file))
                assert.equal(image.width, DEFAULT_WIDTH)
                assert.ok(image.height <= 400, `${theme} 第 ${file} 高 ${image.height}`)
                let contentPixels = 0
                // 靠近正文的 2px 内可能有字体抗锯齿/次像素渲染的彩边，只检查外侧纯背景带。
                const borderEnd = PAGE_PADDING - 2
                for (let y = 0; y < image.height; y += 1) {
                    for (let x = 0; x < image.width; x += 1) {
                        const color = image.pixel(x, y)
                        const inMargin = x < borderEnd || x >= image.width - borderEnd || y < borderEnd || y >= image.height - borderEnd
                        if (inMargin) {
                            assert.equal(color, background, `${theme} 留白处 (${x},${y}) 应为主题背景色`)
                        } else if (color !== background && (x + y) % 8 === 0) {
                            contentPixels += 1
                        }
                    }
                }
                assert.ok(contentPixels > 0, `${theme} 第 ${file} 中间应有正文内容`)
            }
        } finally {
            await rm(outputDir, { recursive: true, force: true })
        }
    }
})

test('renderMarkdownImages system 主题按系统深浅色输出对应背景', async (t) => {
    const browserPath = resolveBrowserPath()
    if (!browserPath) return t.skip('本机没有找到 Chrome / Edge')
    const outputDir = await mkdtemp(path.join(os.tmpdir(), 'dsh-qq-render-system-'))
    const probe = await launchBrowser(browserPath, 15000)
    let prefersDark = false
    try {
        const conn = await CdpConnection.connect(probe.wsUrl, 10000)
        const { targetId } = await conn.send('Target.createTarget', { url: 'about:blank' })
        const { sessionId } = await conn.send('Target.attachToTarget', { targetId, flatten: true })
        await conn.send('Page.enable', {}, sessionId)
        const scheme = await conn.send('Runtime.evaluate', {
            expression: "matchMedia('(prefers-color-scheme: dark)').matches",
            returnByValue: true,
        }, sessionId)
        prefersDark = scheme?.result?.value === true
        conn.close()
    } finally {
        try { probe.child.kill() } catch { /* ignore */ }
        await removeDirWithRetry(probe.profileDir)
    }
    try {
        const files = await renderMarkdownImages('# 跟随系统\n\n系统深色时用深色背景，否则用浅色背景。', { outputDir, theme: 'system', maxPageHeight: 400, timeoutMs: 30000 })
        assert.equal(files.length, 1)
        const image = pngPixels(await readFile(files[0]))
        assert.equal(image.pixel(0, 0), prefersDark ? '0d1117' : 'ffffff')
    } finally {
        await rm(outputDir, { recursive: true, force: true })
    }
})
