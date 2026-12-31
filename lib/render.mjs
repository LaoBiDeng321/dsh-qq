import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import MarkdownIt from 'markdown-it'

/**
 * 把一段 Markdown 渲染成适合 QQ 发送的图片。
 *
 * QQ 聊天里除了官方机器人之外都不渲染 Markdown，模型输出里那些 #、**、|---| 会原样出现在气泡里；
 * 所以「工作型」的长回复（超过 maxBubbles 条）先交给 markdown-it 转成 HTML，
 * 再用本机 Chrome / Edge 无头模式按页面切段截图，最后作为图片消息发出去。
 *
 * 尺寸取舍：QQ 对超大图片会重压缩，文字（尤其中文）就容易糊。
 * 这里不追高分辨率，而是把字做大一点：宽 820px、正文 24px、行高 1.66；
 * 每张图高度封顶约 1100px。分页优先按标题分节，整节放不下才另起一张，不会把标题和正文拆散。
 */

export const DEFAULT_WIDTH = 820
export const MIN_WIDTH = 480
export const MAX_WIDTH = 2400
export const DEFAULT_MAX_PAGE_HEIGHT = 1100
export const DEFAULT_THEME = 'light'
export const DEFAULT_FONT_SIZE = 24
/** 两套主题预设：浅色（默认）与深色。只改配色，排版完全一致。 */
export const THEMES = {
    light: {
        bg: '#ffffff',
        text: '#1f2328',
        heading: '#1f2328',
        muted: '#57606a',
        border: '#d0d7de',
        accent: '#0969da',
        quoteBg: '#f6f8fa',
        codeBg: '#f0f2f5',
        preBg: '#f6f8fa',
        thBg: '#f6f8fa',
    },
    dark: {
        bg: '#0d1117',
        text: '#e6edf3',
        heading: '#e6edf3',
        muted: '#8b949e',
        border: '#30363d',
        accent: '#58a6ff',
        quoteBg: '#161b22',
        codeBg: '#1f2733',
        preBg: '#161b22',
        thBg: '#161b22',
    },
}
const PAGE_BREAK_MARGIN = 26
const PAGE_TAIL_SPACE = 14
const KEEP_RENDERED_MS = 3 * 24 * 60 * 60 * 1000

const md = new MarkdownIt({ html: false, linkify: true, breaks: true, typographer: false })

/** 不认识的取值一律回退到浅色。 */
export function normalizeTheme(value) {
    return String(value ?? '').trim().toLowerCase() === 'dark' ? 'dark' : 'light'
}

/** 宽度夹在 480–2400 之间；再宽 QQ 也会压，再窄中文一行放不下几个字。 */
export function normalizeWidth(value) {
    const width = Math.floor(Number(value))
    if (!Number.isFinite(width)) return DEFAULT_WIDTH
    return Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, width))
}

function escapeAttr(value) {
    return String(value ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function stylesheet(width, themeName = DEFAULT_THEME, fontSize = DEFAULT_FONT_SIZE) {
    const p = THEMES[normalizeTheme(themeName)]
    const fs = Math.max(16, Math.min(40, Math.floor(Number(fontSize) || DEFAULT_FONT_SIZE)))
    const h1 = Math.round(fs * 1.42)
    const h2 = Math.round(fs * 1.25)
    const h3 = Math.round(fs * 1.125)
    const h4 = Math.round(fs * 1.04)
    const code = Math.round(fs * 0.875)
    const preCode = Math.max(14, Math.round(fs * 0.84))
    return `
html, body { margin: 0; padding: 0; background: ${p.bg}; }
body { width: ${width}px; }
.md-page {
  box-sizing: border-box;
  width: ${width}px;
  padding: 40px 42px 46px;
  background: ${p.bg};
  color: ${p.text};
  font-family: "Segoe UI", "Microsoft YaHei", "PingFang SC", "Noto Sans SC", "Hiragino Sans GB", sans-serif;
  font-size: ${fs}px;
  line-height: 1.66;
  word-break: break-word;
  overflow-wrap: anywhere;
}
.md-page > :first-child { margin-top: 0; }
.md-page > :last-child { margin-bottom: 0; }
.md-page h1, .md-page h2, .md-page h3, .md-page h4, .md-page h5, .md-page h6 {
  font-weight: 700;
  line-height: 1.35;
  margin: 22px 0 12px;
  color: ${p.heading};
}
.md-page h1 { font-size: ${h1}px; padding-bottom: 10px; border-bottom: 2px solid ${p.border}; }
.md-page h2 { font-size: ${h2}px; padding-bottom: 6px; border-bottom: 1px solid ${p.border}; }
.md-page h3 { font-size: ${h3}px; }
.md-page h4 { font-size: ${h4}px; }
.md-page h5, .md-page h6 { font-size: ${fs}px; color: ${p.muted}; }
.md-page p { margin: 12px 0; }
.md-page ul, .md-page ol { margin: 12px 0; padding-left: 1.5em; }
.md-page li { margin: 6px 0; }
.md-page li > p { margin: 6px 0; }
.md-page blockquote {
  margin: 14px 0;
  padding: 6px 16px;
  border-left: 4px solid ${p.accent};
  color: ${p.muted};
  background: ${p.quoteBg};
}
.md-page blockquote > :first-child { margin-top: 0; }
.md-page blockquote > :last-child { margin-bottom: 0; }
.md-page code {
  font-family: "Cascadia Mono", Consolas, "Courier New", monospace;
  font-size: ${code}px;
  background: ${p.codeBg};
  padding: 2px 6px;
  border-radius: 5px;
}
.md-page pre {
  margin: 14px 0;
  padding: 14px 16px;
  background: ${p.preBg};
  border: 1px solid ${p.border};
  border-radius: 8px;
  white-space: pre-wrap;
  word-break: break-word;
  overflow-wrap: anywhere;
}
.md-page pre code { background: transparent; padding: 0; font-size: ${preCode}px; line-height: 1.55; }
.md-page table { border-collapse: collapse; width: 100%; margin: 14px 0; font-size: ${code}px; }
.md-page th, .md-page td { border: 1px solid ${p.border}; padding: 8px 10px; text-align: left; vertical-align: top; word-break: break-word; }
.md-page th { background: ${p.thBg}; font-weight: 700; }
.md-page a { color: ${p.accent}; text-decoration: underline; }
.md-page img { max-width: 100%; height: auto; border-radius: 6px; }
.md-page hr { border: 0; border-top: 2px solid ${p.border}; margin: 20px 0; }
.md-page strong { font-weight: 700; }
.md-page input[type="checkbox"] { width: 20px; height: 20px; margin: 0 6px 0 0; vertical-align: -2px; }
`
}

/** 把 Markdown 转成完整的 HTML 文档（给无头浏览器截图用）。 */
export function buildMarkdownHtml(markdown, options = {}) {
    const width = normalizeWidth(options.width)
    const theme = normalizeTheme(options.theme)
    const fontSize = Math.max(16, Math.min(40, Math.floor(Number(options.fontSize ?? DEFAULT_FONT_SIZE) || DEFAULT_FONT_SIZE)))
    const body = md.render(String(markdown ?? ''))
    const base = options.baseHref ? `<base href="${escapeAttr(options.baseHref)}">` : ''
    return [
        '<!doctype html>',
        `<html lang="zh-CN" data-theme="${theme}">`,
        '<head>',
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        base,
        `<style>${stylesheet(width, theme, fontSize)}</style>`,
        '</head>',
        '<body>',
        `<article class="md-page">${body}</article>`,
        '</body>',
        '</html>',
    ].join('\n')
}

function cleanBlocks(blocks) {
    return (Array.isArray(blocks) ? blocks : [])
        .filter(block => Number.isFinite(block?.top) && Number.isFinite(block?.bottom) && block.bottom > block.top)
        .map(block => ({
            top: Math.max(0, block.top),
            bottom: Math.max(block.top, block.bottom),
            heading: Number.isInteger(block?.heading) && block.heading >= 1 && block.heading <= 6 ? block.heading : 0,
        }))
}

/**
 * 把一段连续的块切成多张图：第一张从 rangeTop 开始，最后一张到 rangeBottom 结束，中间按 max 封顶。
 * 单个元素比一页还高（超长代码块、大表格）时按页高切片。
 */
function paginateRange(list, rangeTop, rangeBottom, max) {
    const pages = []
    let pageTop = 0
    let pageBottom = 0
    let started = false

    const close = (isLast) => {
        if (!started) return
        const top = pages.length === 0 ? rangeTop : Math.max(0, Math.floor(pageTop - PAGE_BREAK_MARGIN))
        const bottom = isLast ? rangeBottom : Math.min(rangeBottom, Math.ceil(pageBottom + PAGE_TAIL_SPACE))
        if (bottom - top > 8) pages.push({ top, height: Math.ceil(bottom - top) })
        started = false
    }

    for (const block of list) {
        const blockHeight = block.bottom - block.top
        if (blockHeight > max) {
            // 单个元素比一页还高：按页高切片，宁可切开也不能被压成缩略图。
            close(false)
            let y = block.top
            while (y < block.bottom) {
                const sliceBottom = Math.min(block.bottom, y + max)
                pages.push({ top: Math.floor(y), height: Math.ceil(sliceBottom - y) })
                y = sliceBottom
            }
            pageTop = block.bottom + 1
            pageBottom = block.bottom
            continue
        }
        if (!started) {
            pageTop = block.top
            pageBottom = block.bottom
            started = true
            continue
        }
        if (block.bottom - pageTop > max) {
            close(false)
            pageTop = block.top
            pageBottom = block.bottom
            started = true
            continue
        }
        pageBottom = block.bottom
    }
    close(true)
    return pages
}

/**
 * 按内容块把整页切成若干张不超过 maxHeight 的图（不分标题，纯贪心打包）。
 * blocks 是顶层元素的 [{top, bottom}]（CSS 像素，相对文档顶部）；totalHeight 是整页高度。
 */
export function paginateBlocks(blocks, totalHeight, maxHeight = DEFAULT_MAX_PAGE_HEIGHT) {
    const max = Math.max(200, Math.floor(Number(maxHeight) || DEFAULT_MAX_PAGE_HEIGHT))
    const list = cleanBlocks(blocks)
    const height = Math.max(Number(totalHeight) || 0, list.length > 0 ? list[list.length - 1].bottom : 0)
    if (height <= 0) return []
    return paginateRange(list, 0, height, max)
}

/** 选分节用的标题层级：取出现至少两次的最浅标题层级（文档只有一个大标题时不会拿它硬切）。 */
function pickSectionLevel(list) {
    const counts = new Map()
    for (const block of list) {
        if (block.heading > 0) counts.set(block.heading, (counts.get(block.heading) ?? 0) + 1)
    }
    const levels = [...counts.entries()].sort((a, b) => a[0] - b[0])
    for (const [level, count] of levels) {
        if (count >= 2) return level
    }
    return 0
}

/**
 * 优先按标题分节分页：同一节的标题和正文尽量留在同一张图里，整节放不下时才另起一张；
 * 只有某一节本身就超过 maxHeight 时，才把这一节退回按块（必要时按页高切片）拆分。
 * blocks 里的 heading 是标题层级（h1=1 … h6=6，非标题为 0 或缺省）。
 */
export function paginateByHeadings(blocks, totalHeight, maxHeight = DEFAULT_MAX_PAGE_HEIGHT) {
    const max = Math.max(200, Math.floor(Number(maxHeight) || DEFAULT_MAX_PAGE_HEIGHT))
    const list = cleanBlocks(blocks)
    const height = Math.max(Number(totalHeight) || 0, list.length > 0 ? list[list.length - 1].bottom : 0)
    if (height <= 0) return []
    const level = pickSectionLevel(list)
    if (level === 0) return paginateRange(list, 0, height, max)

    const sections = []
    let current = []
    for (const block of list) {
        if (block.heading === level && current.length > 0) {
            sections.push(current)
            current = []
        }
        current.push(block)
    }
    if (current.length > 0) sections.push(current)

    const pages = []
    let pending = []
    const close = (isLast) => {
        if (pending.length === 0) return
        const first = pending[0]
        const last = pending[pending.length - 1]
        const top = pages.length === 0 ? 0 : Math.max(0, Math.floor(first.top - PAGE_BREAK_MARGIN))
        const bottom = isLast ? height : Math.min(height, Math.ceil(last.bottom + PAGE_TAIL_SPACE))
        if (bottom - top > 8) pages.push({ top, height: Math.ceil(bottom - top) })
        pending = []
    }

    for (let index = 0; index < sections.length; index += 1) {
        const section = sections[index]
        const sectionTop = section[0].top
        const sectionBottom = section[section.length - 1].bottom
        const isLast = index === sections.length - 1
        if (sectionBottom - sectionTop > max) {
            // 这一节本身比一页还高：先收掉已攒的块，再把这一节按块拆（必要时切片）。
            close(false)
            const top = pages.length === 0 ? 0 : Math.max(0, Math.floor(sectionTop - PAGE_BREAK_MARGIN))
            const bottom = isLast ? height : Math.min(height, Math.ceil(sectionBottom + PAGE_TAIL_SPACE))
            pages.push(...paginateRange(section, top, bottom, max))
            continue
        }
        if (pending.length > 0 && sectionBottom - pending[0].top > max) close(false)
        pending = pending.concat(section)
    }
    close(true)
    return pages
}

function browserCandidates(env = process.env) {
    const explicit = String(env.DSH_QQ_BROWSER ?? '').trim()
    if (explicit !== '') return [explicit]
    if (process.platform === 'win32') {
        const pf = env.ProgramFiles ?? 'C:\\Program Files'
        const pf86 = env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'
        const local = env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local')
        return [
            path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
            path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
            path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
            path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
            path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
            path.join(local, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        ]
    }
    if (process.platform === 'darwin') {
        return [
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
            '/Applications/Chromium.app/Contents/MacOS/Chromium',
        ]
    }
    return [
        '/usr/bin/google-chrome',
        '/usr/bin/google-chrome-stable',
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/usr/bin/microsoft-edge',
        '/snap/bin/chromium',
    ]
}

function fromPath(names, env) {
    const dirs = String(env.PATH ?? env.Path ?? '').split(path.delimiter).filter(Boolean)
    for (const name of names) {
        for (const dir of dirs) {
            const full = path.join(dir, name)
            if (existsSync(full)) return full
        }
    }
    return null
}

/** 找本机可用的 Chrome / Edge；找不到返回 null（调用方回退到纯文字发送）。 */
export function resolveBrowserPath(env = process.env) {
    for (const candidate of browserCandidates(env)) {
        if (candidate && existsSync(candidate)) return candidate
    }
    if (process.platform === 'win32') return fromPath(['chrome.exe', 'msedge.exe', 'chromium.exe'], env)
    return fromPath(['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'], env)
}

async function resolveWebSocket() {
    if (typeof globalThis.WebSocket === 'function') return globalThis.WebSocket
    const mod = await import('ws')
    return mod.default ?? mod.WebSocket
}

class CdpConnection {
    constructor(socket) {
        this.socket = socket
        this.seq = 0
        this.pending = new Map()
        this.waiters = []
    }

    static async connect(url, timeoutMs = 10000) {
        const WebSocketImpl = await resolveWebSocket()
        const socket = new WebSocketImpl(url)
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('连接浏览器调试端口超时')), timeoutMs)
            socket.addEventListener('open', () => { clearTimeout(timer); resolve() }, { once: true })
            socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('连接浏览器调试端口失败')) }, { once: true })
        })
        const conn = new CdpConnection(socket)
        socket.addEventListener('message', event => conn.receive(event?.data))
        socket.addEventListener('close', () => conn.failAll(new Error('浏览器调试连接已断开')))
        return conn
    }

    receive(raw) {
        let text = raw
        if (typeof raw !== 'string') {
            if (Buffer.isBuffer(raw)) text = raw.toString('utf8')
            else if (Array.isArray(raw)) text = Buffer.concat(raw).toString('utf8')
            else text = String(raw ?? '')
        }
        let message
        try { message = JSON.parse(text) } catch { return }
        if (message.id !== undefined) {
            const pending = this.pending.get(message.id)
            if (pending === undefined) return
            this.pending.delete(message.id)
            if (message.error) pending.reject(new Error(String(message.error.message ?? 'CDP 调用失败')))
            else pending.resolve(message.result ?? {})
            return
        }
        if (message.method !== undefined) {
            for (const waiter of [...this.waiters]) {
                if (waiter.method !== message.method) continue
                if (waiter.sessionId !== undefined && waiter.sessionId !== message.sessionId) continue
                const index = this.waiters.indexOf(waiter)
                if (index >= 0) this.waiters.splice(index, 1)
                clearTimeout(waiter.timer)
                waiter.resolve(message.params ?? {})
            }
        }
    }

    send(method, params = {}, sessionId = undefined) {
        const id = ++this.seq
        const payload = { id, method, params }
        if (sessionId !== undefined) payload.sessionId = sessionId
        return new Promise((resolve, reject) => {
            this.pending.set(id, { resolve, reject })
            try { this.socket.send(JSON.stringify(payload)) }
            catch (error) { this.pending.delete(id); reject(error) }
        })
    }

    waitFor(method, { sessionId, timeoutMs = 15000 } = {}) {
        return new Promise((resolve, reject) => {
            const waiter = { method, sessionId, resolve, timer: null }
            waiter.timer = setTimeout(() => {
                const index = this.waiters.indexOf(waiter)
                if (index >= 0) this.waiters.splice(index, 1)
                reject(new Error(`等待浏览器事件 ${method} 超时`))
            }, timeoutMs)
            this.waiters.push(waiter)
        })
    }

    failAll(error) {
        for (const pending of this.pending.values()) pending.reject(error)
        this.pending.clear()
        for (const waiter of this.waiters) { clearTimeout(waiter.timer); waiter.reject(error) }
        this.waiters = []
    }

    close() {
        try { this.socket.close() } catch { /* ignore */ }
    }
}

async function launchBrowser(browser, timeoutMs) {
    const profileDir = await mkdtemp(path.join(os.tmpdir(), 'dsh-qq-chrome-'))
    const args = [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-extensions',
        '--disable-background-networking',
        '--disable-sync',
        '--metrics-recording-only',
        '--mute-audio',
        '--remote-debugging-port=0',
        `--user-data-dir=${profileDir}`,
        'about:blank',
    ]
    const child = spawn(browser, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
    let stderr = ''
    const wsUrl = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('启动无头浏览器超时')), timeoutMs)
        child.stderr.on('data', chunk => {
            stderr += String(chunk)
            const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/)
            if (match) { clearTimeout(timer); resolve(match[1]) }
        })
        child.once('error', error => { clearTimeout(timer); reject(error) })
        child.once('exit', code => {
            clearTimeout(timer)
            reject(new Error(`浏览器提前退出（code=${code}）${stderr.trim().slice(0, 200)}`))
        })
    })
    return { child, profileDir, wsUrl }
}

async function removeDirWithRetry(dir) {
    if (!dir) return
    for (let attempt = 0; attempt < 6; attempt += 1) {
        try { await rm(dir, { recursive: true, force: true }); return }
        catch { await new Promise(resolve => setTimeout(resolve, 150)) }
    }
}

async function pruneOldRenders(dir) {
    let entries
    try { entries = await readdir(dir, { withFileTypes: true }) } catch { return }
    const now = Date.now()
    for (const entry of entries) {
        if (!entry.isDirectory() || !entry.name.startsWith('md-')) continue
        const full = path.join(dir, entry.name)
        try {
            const info = await stat(full)
            if (now - info.mtimeMs > KEEP_RENDERED_MS) await rm(full, { recursive: true, force: true })
        } catch { /* ignore */ }
    }
}

const MEASURE_SCRIPT = `(() => {
  const root = document.querySelector('.md-page')
  if (!root) return { height: 0, blocks: [] }
  const scrollY = window.scrollY || window.pageYOffset || 0
  const blocks = Array.from(root.children).map(el => {
    const rect = el.getBoundingClientRect()
    const heading = /^H([1-6])$/.exec(el.tagName)
    return { top: rect.top + scrollY, bottom: rect.bottom + scrollY, heading: heading ? Number(heading[1]) : 0 }
  }).filter(block => block.bottom > block.top)
  return { height: root.getBoundingClientRect().height, blocks }
})()`

/**
 * 渲染 Markdown 为若干张 PNG，返回文件路径数组。
 * options: { outputDir, width, maxPageHeight, theme, fontSize, baseHref, browserPath, env, timeoutMs }
 */
export async function renderMarkdownImages(markdown, options = {}) {
    const width = normalizeWidth(options.width)
    const maxPageHeight = Math.max(200, Math.floor(Number(options.maxPageHeight ?? DEFAULT_MAX_PAGE_HEIGHT) || DEFAULT_MAX_PAGE_HEIGHT))
    const theme = normalizeTheme(options.theme)
    const fontSize = Math.max(16, Math.min(40, Math.floor(Number(options.fontSize ?? DEFAULT_FONT_SIZE) || DEFAULT_FONT_SIZE)))
    const timeoutMs = Math.max(5000, Number(options.timeoutMs ?? 30000) || 30000)
    const browser = String(options.browserPath ?? '').trim() || resolveBrowserPath(options.env ?? process.env)
    if (!browser) {
        throw new Error('没有找到 Chrome / Edge，无法把 Markdown 渲染成图片（可设置环境变量 DSH_QQ_BROWSER）')
    }
    const baseDir = options.outputDir || path.join(os.tmpdir(), 'dsh-qq-rendered')
    await mkdir(baseDir, { recursive: true })
    await pruneOldRenders(baseDir)
    const jobDir = path.join(baseDir, `md-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
    await mkdir(jobDir, { recursive: true })
    const htmlFile = path.join(jobDir, 'page.html')
    await writeFile(htmlFile, buildMarkdownHtml(markdown, { width, theme, fontSize, baseHref: options.baseHref }), 'utf8')

    let session = null
    let conn = null
    let jobDirCleanup = false
    try {
        session = await launchBrowser(browser, Math.min(timeoutMs, 20000))
        conn = await CdpConnection.connect(session.wsUrl, Math.min(timeoutMs, 10000))
        const { targetId } = await conn.send('Target.createTarget', { url: 'about:blank' })
        const { sessionId } = await conn.send('Target.attachToTarget', { targetId, flatten: true })
        await conn.send('Page.enable', {}, sessionId)
        await conn.send('Emulation.setDeviceMetricsOverride', { width, height: 1200, deviceScaleFactor: 1, mobile: false }, sessionId)
        const loaded = conn.waitFor('Page.loadEventFired', { sessionId, timeoutMs })
        await conn.send('Page.navigate', { url: pathToFileURL(htmlFile).href }, sessionId)
        await loaded
        const evaluated = await conn.send('Runtime.evaluate', { expression: MEASURE_SCRIPT, returnByValue: true }, sessionId)
        const metrics = evaluated?.result?.value
        if (!metrics || !Array.isArray(metrics.blocks)) throw new Error('测量页面高度失败')
        const totalHeight = Math.ceil(Number(metrics.height) || 0)
        // paginate === false：整篇不分张，直接截成一张长图（QQ 会压成缩略图，但排版不会被打断）。
        const pages = options.paginate === false
            ? (totalHeight > 0 ? [{ top: 0, height: totalHeight }] : [])
            : paginateByHeadings(metrics.blocks, totalHeight, maxPageHeight)
        if (pages.length === 0) throw new Error('页面没有内容')
        // 把视口拉到整页高度再截图：只让 clip 捕获视口内的区域，
        // 不依赖 captureBeyondViewport——那里在长页面上会把最后一行截掉半截。
        await conn.send('Emulation.setDeviceMetricsOverride', {
            width,
            height: Math.max(1200, totalHeight + 16),
            deviceScaleFactor: 1,
            mobile: false,
        }, sessionId)
        const files = []
        for (let index = 0; index < pages.length; index += 1) {
            const page = pages[index]
            const shot = await conn.send('Page.captureScreenshot', {
                format: 'png',
                clip: { x: 0, y: page.top, width, height: page.height, scale: 1 },
                fromSurface: true,
            }, sessionId)
            if (!shot?.data) throw new Error('截图返回为空')
            const file = path.join(jobDir, `markdown-${index + 1}.png`)
            await writeFile(file, Buffer.from(shot.data, 'base64'))
            files.push(file)
        }
        return files
    } catch (error) {
        jobDirCleanup = true
        throw error
    } finally {
        try { if (conn) conn.close() } catch { /* ignore */ }
        try { session?.child.kill() } catch { /* ignore */ }
        if (session !== null) await removeDirWithRetry(session.profileDir)
        if (jobDirCleanup) await removeDirWithRetry(jobDir)
    }
}
