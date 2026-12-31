import { DEFAULT_FONT_SIZE, DEFAULT_MAX_PAGE_HEIGHT, PAGE_PADDING, THEMES, escapeAttr, normalizeTheme, normalizeWidth, stylesheet } from './render_theme.mjs'
import { image_max_height, json_for_script } from './render_scripts.mjs'

/** 截图舞台：每个分页单独重组 DOM，再按原文档坐标裁出内容，并加上父标题/续页标记。 */
export function build_stage_html(originalInnerHtml, pages, options) {
    const width = normalizeWidth(options.width)
    const theme = normalizeTheme(options.theme)
    const fontSize = Math.max(16, Math.min(40, Math.floor(Number(options.fontSize ?? DEFAULT_FONT_SIZE) || DEFAULT_FONT_SIZE)))
    const maxPageHeight = Math.max(200, Math.floor(Number(options.maxPageHeight ?? DEFAULT_MAX_PAGE_HEIGHT) || DEFAULT_MAX_PAGE_HEIGHT))
    const maxImageHeight = image_max_height(maxPageHeight)
    const base = options.baseHref ? `<base href="${escapeAttr(options.baseHref)}">` : ''
    return [
        '<!doctype html>',
        `<html lang="zh-CN" data-theme="${theme}">`,
        '<head>',
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        base,
        `<style>${stylesheet(width, theme, fontSize)}</style>`,
        `<style>
html, body { margin: 0; padding: 0; background: ${THEMES[theme].bg}; }
body { width: ${width}px; }
#stage { width: ${width}px; background: ${THEMES[theme].bg}; }
.md-page.md-shot-page {
  position: relative;
  box-sizing: border-box;
  width: ${width}px;
  padding: ${PAGE_PADDING}px 0;
  overflow: hidden;
  background: ${THEMES[theme].bg};
}
.md-shot-clip { position: relative; }
.md-shot-origin { position: absolute; left: 0; width: ${width}px; }
.md-shot-origin img { max-width: 100%; height: auto; max-height: ${maxImageHeight}px; }
</style>`,
        '</head>',
        '<body>',
        '<div id="stage"></div>',
        `<script>
(() => {
  const inner = ${json_for_script(originalInnerHtml)}
  const pages = ${json_for_script(pages)}
  const width = ${width}
  const maxImageHeight = ${maxImageHeight}
  const stage = document.getElementById('stage')
  const prepareRoot = (root) => {
    for (const pre of root.querySelectorAll('pre')) {
      const code = pre.querySelector('code')
      const cls = code ? String(code.className || '') : ''
      const match = /(?:^|\\s)language-([^\\s]+)/.exec(cls)
      if (match) pre.dataset.lang = match[1]
    }
    for (const img of root.querySelectorAll('img')) {
      img.style.maxWidth = '100%'
      img.style.height = 'auto'
      img.style.maxHeight = maxImageHeight + 'px'
    }
  }
  const makeOrigin = () => {
    const origin = document.createElement('div')
    origin.className = 'md-shot-origin md-page'
    origin.innerHTML = inner
    prepareRoot(origin)
    return origin
  }
  for (const page of pages) {
    const pageEl = document.createElement('div')
    pageEl.className = 'md-page md-shot-page'
    pageEl.style.width = width + 'px'
    pageEl.style.height = (page.height + ${PAGE_PADDING * 2}) + 'px'
    for (const heading of (page.context || [])) {
      const el = document.createElement('div')
      el.className = 'md-context-heading'
      el.dataset.level = String(heading.level || '')
      el.textContent = heading.text
      pageEl.appendChild(el)
    }
    const origin = makeOrigin()
    const contentHeight = Number.isFinite(page.contentHeight) ? page.contentHeight : page.height
    const clip = document.createElement('div')
    clip.className = 'md-shot-clip'
    clip.style.height = contentHeight + 'px'
    clip.style.width = '100%'
    clip.style.overflow = 'hidden'
    origin.style.top = (-page.top) + 'px'
    clip.appendChild(origin)
    pageEl.appendChild(clip)
    stage.appendChild(pageEl)
    for (const dec of (page.decorations || [])) {
      if (dec.type === 'table_head') {
        const source = origin.children[dec.domIndex]
        const wrap = document.createElement('div')
        wrap.className = 'md-table-continued-wrap'
        wrap.style.height = String(dec.height) + 'px'
        if (source && source.tagName === 'TABLE') {
          const table = document.createElement('table')
          table.className = 'md-table-continued'
          const head_row = source.tHead && source.tHead.rows.length > 0 ? source.tHead.rows[0] : null
          const full_width = source.getBoundingClientRect().width
          if (head_row && full_width > 0) {
            const colgroup = document.createElement('colgroup')
            for (const cell of head_row.cells) {
              const col = document.createElement('col')
              const share = cell.getBoundingClientRect().width / full_width
              col.style.width = (share * 100).toFixed(4) + '%'
              colgroup.appendChild(col)
            }
            table.appendChild(colgroup)
          }
          const thead = source.querySelector(':scope > thead')
          if (thead) table.appendChild(thead.cloneNode(true))
          wrap.appendChild(table)
        }
        pageEl.insertBefore(wrap, clip)
      } else if (dec.type === 'code_lang') {
        const el = document.createElement('div')
        el.className = 'md-code-continued'
        el.textContent = dec.text ? (dec.text + '（续）') : '代码（续）'
        pageEl.insertBefore(el, clip)
      } else if (dec.type === 'list_continue') {
        const el = document.createElement('div')
        el.className = 'md-list-continued'
        const ordered = dec.listTag === 'ol' && dec.ordinal > 0
        el.textContent = ordered ? ('列表（续）· 第 ' + dec.ordinal + ' 项') : '列表（续）'
        pageEl.insertBefore(el, clip)
      }
    }
  }
})()
</script>`,
        '</body>',
        '</html>',
    ].join('\n')
}
