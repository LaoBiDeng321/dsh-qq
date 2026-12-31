import MarkdownIt from 'markdown-it'

export const DEFAULT_WIDTH = 820
export const MIN_WIDTH = 480
export const MAX_WIDTH = 2400
export const DEFAULT_MAX_PAGE_HEIGHT = 1100
export const DEFAULT_THEME = 'light'
export const DEFAULT_FONT_SIZE = 24
/** 每张输出图片四周的主题色留白；高度会从分页可用高度里扣除，保证成品不超页高。 */
export const PAGE_PADDING = 32
export const CONTEXT_HEADING_HEIGHT = 30
export const CODE_CONTINUATION_HEIGHT = 36
export const LIST_CONTINUATION_HEIGHT = 28
/** 两套实际配色：浅色（默认）与深色。只改配色，排版完全一致。 */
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
const KEEP_RENDERED_MS = 3 * 24 * 60 * 60 * 1000

const md = new MarkdownIt({ html: false, linkify: true, breaks: true, typographer: false })

/** 主题预设：light / dark / system（system 在渲染时按系统深浅色解析）。不认识的取值回退浅色。 */
export function normalizeTheme(value) {
    const theme = String(value ?? '').trim().toLowerCase()
    if (theme === 'dark' || theme === 'system') return theme
    return 'light'
}

/** 把主题预设解析为实际配色；system 由 prefersDark（系统是否深色）决定。静态 HTML 默认按浅色。 */
export function resolveTheme(value, prefersDark = false) {
    const theme = normalizeTheme(value)
    if (theme === 'system') return prefersDark ? 'dark' : 'light'
    return theme
}

/** 宽度夹在 480–2400 之间；再宽 QQ 也会压，再窄中文一行放不下几个字。 */
export function normalizeWidth(value) {
    const width = Math.floor(Number(value))
    if (!Number.isFinite(width)) return DEFAULT_WIDTH
    return Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, width))
}

/** strict：超高子树只拆自己的子标题；pack_siblings：同父下可完整放下的兄弟/尾部可贪心同页。 */
export function normalizePaginateMode(value) {
    return String(value ?? '').trim() === 'pack_siblings' ? 'pack_siblings' : 'strict'
}

export function escapeAttr(value) {
    return String(value ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export function stylesheet(width, themeName = DEFAULT_THEME, fontSize = DEFAULT_FONT_SIZE) {
    const p = THEMES[resolveTheme(themeName)]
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
  padding: 0 ${PAGE_PADDING}px;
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
.md-page pre[data-lang]::before {
  content: attr(data-lang);
  display: block;
  height: 22px;
  line-height: 22px;
  margin: 0 0 8px;
  padding-bottom: 6px;
  border-bottom: 1px solid ${p.border};
  color: ${p.muted};
  font-family: "Cascadia Mono", Consolas, "Courier New", monospace;
  font-size: 16px;
  font-weight: 600;
  background: transparent;
}
.md-page table { border-collapse: collapse; width: 100%; margin: 14px 0; font-size: ${code}px; }
.md-page th, .md-page td { border: 1px solid ${p.border}; padding: 8px 10px; text-align: left; vertical-align: top; word-break: break-word; }
.md-page th { background: ${p.thBg}; font-weight: 700; }
.md-page a { color: ${p.accent}; text-decoration: underline; }
.md-page img { max-width: 100%; height: auto; border-radius: 6px; }
.md-page hr { border: 0; border-top: 2px solid ${p.border}; margin: 20px 0; }
.md-page strong { font-weight: 700; }
.md-page input[type="checkbox"] { width: 20px; height: 20px; margin: 0 6px 0 0; vertical-align: -2px; }
.md-page.md-shot-page { padding: 0; }
.md-shot-clip { width: 100%; overflow: hidden; }
.md-context-heading {
  box-sizing: border-box;
  height: ${CONTEXT_HEADING_HEIGHT}px;
  line-height: ${CONTEXT_HEADING_HEIGHT - 2}px;
  margin: 0 ${PAGE_PADDING}px;
  padding-left: 10px;
  border-left: 3px solid ${p.accent};
  border-bottom: 1px solid ${p.border};
  color: ${p.muted};
  font-size: 20px;
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.md-table-continued-wrap { margin: 0 ${PAGE_PADDING}px; overflow: hidden; }
.md-page .md-table-continued { width: 100%; margin: 0; table-layout: fixed; }
.md-code-continued {
  box-sizing: border-box;
  height: ${CODE_CONTINUATION_HEIGHT}px;
  line-height: 20px;
  margin: 0 ${PAGE_PADDING}px;
  padding: 7px 16px;
  color: ${p.muted};
  background: ${p.preBg};
  border: 1px solid ${p.border};
  border-bottom: 0;
  border-radius: 8px 8px 0 0;
  font-family: "Cascadia Mono", Consolas, "Courier New", monospace;
  font-size: 16px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.md-list-continued {
  box-sizing: border-box;
  height: ${LIST_CONTINUATION_HEIGHT}px;
  line-height: ${LIST_CONTINUATION_HEIGHT}px;
  margin: 0 ${PAGE_PADDING}px;
  color: ${p.muted};
  font-size: 18px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
`
}

/** 把 Markdown 转成完整的 HTML 文档（给无头浏览器截图用）。 */
export function buildMarkdownHtml(markdown, options = {}) {
    const width = normalizeWidth(options.width)
    const theme = resolveTheme(options.theme)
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
