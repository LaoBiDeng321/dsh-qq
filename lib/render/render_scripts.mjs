import { CONTEXT_HEADING_HEIGHT } from './render_theme.mjs'

export function json_for_script(value) {
    return JSON.stringify(value)
        .replace(/</g, '\\u003c')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029')
}

/** 图片独占续页时还要给最多 6 级父标题留出位置；等比缩到单页可容纳的高度。 */
export function image_max_height(maxPageHeight) {
    return Math.max(40, maxPageHeight - 96 - 6 * CONTEXT_HEADING_HEIGHT)
}

/** 测量前给代码块标语言、把超大图片等比压到单页可容纳的高度。 */
export function prepare_page_script(maxPageHeight, theme, fontSize) {
    const maxImageHeight = image_max_height(maxPageHeight)
    return `(() => {
  const root = document.querySelector('.md-page')
  if (!root) return
  for (const pre of root.querySelectorAll('pre')) {
    const code = pre.querySelector('code')
    const cls = code ? String(code.className || '') : ''
    const match = /(?:^|\\s)language-([^\\s]+)/.exec(cls)
    if (match) pre.dataset.lang = match[1]
  }
  for (const img of root.querySelectorAll('img')) {
    img.style.maxWidth = '100%'
    img.style.height = 'auto'
    img.style.maxHeight = '${maxImageHeight}px'
  }
})()`
}

export const MEASURE_SCRIPT = `(() => {
  const root = document.querySelector('.md-page')
  if (!root) return { height: 0, blocks: [] }
  const scrollY = window.scrollY || window.pageYOffset || 0
  const fitChildren = (top, bottom, children) => {
    if (!children || children.length === 0) return undefined
    const sorted = children.slice().sort((a, b) => a.top - b.top || a.bottom - b.bottom)
    sorted[0] = { ...sorted[0], top: Math.min(sorted[0].top, top) }
    const lastIndex = sorted.length - 1
    sorted[lastIndex] = { ...sorted[lastIndex], bottom: Math.max(sorted[lastIndex].bottom, bottom) }
    return sorted
  }
  const mergeVisual = (rects) => {
    const sorted = rects.filter(rect => rect.width > 0.5 && rect.height > 0.5).slice().sort((a, b) => a.top - b.top || a.left - b.left)
    const lines = []
    for (const rect of sorted) {
      const last = lines[lines.length - 1]
      if (last && rect.top < last.bottom - 2 && rect.bottom > last.top + 2) {
        last.top = Math.min(last.top, rect.top)
        last.bottom = Math.max(last.bottom, rect.bottom)
      } else {
        lines.push({ top: rect.top, bottom: rect.bottom })
      }
    }
    return lines.map(line => ({ top: line.top + scrollY, bottom: line.bottom + scrollY }))
  }
  const logicalLines = (el) => {
    const groups = []
    let current = []
    const flush = () => {
      if (current.length === 0) return
      const lines = mergeVisual(current)
      if (lines.length > 0) {
        const top = Math.min(...lines.map(line => line.top))
        const bottom = Math.max(...lines.map(line => line.bottom))
        groups.push(lines.length > 1 ? { top, bottom, children: lines } : { top, bottom })
      }
      current = []
    }
    const addText = (node) => {
      const value = node.nodeValue || ''
      let start = 0
      while (start <= value.length) {
        const newline = value.indexOf('\\n', start)
        const end = newline === -1 ? value.length : newline
        if (end > start && value.slice(start, end).trim()) {
          const range = document.createRange()
          range.setStart(node, start)
          range.setEnd(node, end)
          const fragments = range.getClientRects()
          for (let index = 0; index < fragments.length; index += 1) current.push(fragments[index])
        }
        if (newline === -1) break
        flush()
        start = newline + 1
      }
    }
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
    let node
    while ((node = walker.nextNode())) {
      if (node.nodeType === Node.TEXT_NODE) addText(node)
      else if (node.tagName === 'BR') flush()
      else if (node !== el && /^(IMG|INPUT|SVG|CANVAS|VIDEO)$/.test(node.tagName)) {
        const rect = node.getBoundingClientRect()
        if (rect.width > 0.5 && rect.height > 0.5) current.push(rect)
      }
    }
    flush()
    return groups
  }
  function measure(el) {
    const rect = el.getBoundingClientRect()
    if (rect.bottom <= rect.top) return null
    const top = rect.top + scrollY
    const bottom = rect.bottom + scrollY
    const heading = /^H([1-6])$/.exec(el.tagName)
    const node = { top, bottom, heading: heading ? Number(heading[1]) : 0 }
    if (el.tagName === 'TABLE') {
      const rows = Array.from(el.querySelectorAll(':scope > thead > tr, :scope > tbody > tr, :scope > tfoot > tr, :scope > tr')).map(row => {
        const rowRect = row.getBoundingClientRect()
        return { top: rowRect.top + scrollY, bottom: rowRect.bottom + scrollY }
      }).filter(row => row.bottom > row.top)
      if (rows.length > 0) {
        node.children = fitChildren(top, bottom, rows)
        return node
      }
    }
    if (el.tagName === 'UL' || el.tagName === 'OL') {
      const items = Array.from(el.children).filter(child => child.tagName === 'LI').map(measure).filter(Boolean)
      if (items.length > 0) {
        node.children = fitChildren(top, bottom, items)
        return node
      }
    }
    if (el.tagName === 'BLOCKQUOTE' || el.tagName === 'DIV' || el.tagName === 'SECTION') {
      const children = Array.from(el.children).map(measure).filter(Boolean)
      if (children.length > 0) {
        node.children = fitChildren(top, bottom, children)
        return node
      }
    }
    const lines = logicalLines(el)
    if (lines.length > 0) node.children = fitChildren(top, bottom, lines)
    return node
  }
  const blocks = Array.from(root.children).map(measure).filter(Boolean)
  blocks.sort((a, b) => a.top - b.top || a.bottom - b.bottom)
  return { height: root.getBoundingClientRect().height, blocks }
})()`

export const MEASURE_SCRIPT_V2 = `(() => {
  const root = document.querySelector('.md-page')
  if (!root) return { height: 0, blocks: [] }
  const scrollY = window.scrollY || window.pageYOffset || 0
  const fitChildren = (top, bottom, children) => {
    if (!children || children.length === 0) return undefined
    const sorted = children.slice().sort((a, b) => a.top - b.top || a.bottom - b.bottom)
    sorted[0] = { ...sorted[0], top: Math.min(sorted[0].top, top) }
    const lastIndex = sorted.length - 1
    sorted[lastIndex] = { ...sorted[lastIndex], bottom: Math.max(sorted[lastIndex].bottom, bottom) }
    return sorted
  }
  const mergeVisual = (rects) => {
    const sorted = rects.filter(rect => rect.width > 0.5 && rect.height > 0.5).slice().sort((a, b) => a.top - b.top || a.left - b.left)
    const lines = []
    for (const rect of sorted) {
      const last = lines[lines.length - 1]
      if (last && rect.top < last.bottom - 2 && rect.bottom > last.top + 2) {
        last.top = Math.min(last.top, rect.top)
        last.bottom = Math.max(last.bottom, rect.bottom)
      } else {
        lines.push({ top: rect.top, bottom: rect.bottom })
      }
    }
    return lines.map(line => ({ top: line.top + scrollY, bottom: line.bottom + scrollY }))
  }
  const logicalLines = (el) => {
    const groups = []
    let current = []
    const flush = () => {
      if (current.length === 0) return
      const lines = mergeVisual(current)
      if (lines.length > 0) {
        const top = Math.min(...lines.map(line => line.top))
        const bottom = Math.max(...lines.map(line => line.bottom))
        groups.push(lines.length > 1 ? { top, bottom, children: lines } : { top, bottom })
      }
      current = []
    }
    const addText = (node) => {
      const value = node.nodeValue || ''
      let start = 0
      while (start <= value.length) {
        const newline = value.indexOf('\\n', start)
        const end = newline === -1 ? value.length : newline
        if (end > start && value.slice(start, end).trim()) {
          const range = document.createRange()
          range.setStart(node, start)
          range.setEnd(node, end)
          const fragments = range.getClientRects()
          for (let index = 0; index < fragments.length; index += 1) current.push(fragments[index])
        }
        if (newline === -1) break
        flush()
        start = newline + 1
      }
    }
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
    let node
    while ((node = walker.nextNode())) {
      if (node.nodeType === Node.TEXT_NODE) addText(node)
      else if (node.tagName === 'BR') flush()
      else if (node !== el && /^(IMG|INPUT|SVG|CANVAS|VIDEO)$/.test(node.tagName)) {
        const rect = node.getBoundingClientRect()
        if (rect.width > 0.5 && rect.height > 0.5) current.push(rect)
      }
    }
    flush()
    return groups
  }
  const classify = (el) => {
    if (/^H[1-6]$/.test(el.tagName)) return 'heading'
    if (el.tagName === 'PRE') return 'code'
    if (el.tagName === 'TABLE') return 'table'
    if (el.tagName === 'UL' || el.tagName === 'OL') return 'list'
    if (el.tagName === 'BLOCKQUOTE') return 'blockquote'
    if (el.tagName === 'IMG') return 'image'
    if (el.tagName === 'P' && el.querySelector('img') && !(el.textContent || '').trim()) return 'image'
    return 'paragraph'
  }
  function measure(el, domIndex, kindOverride = null) {
    const rect = el.getBoundingClientRect()
    if (rect.bottom <= rect.top) return null
    const top = rect.top + scrollY
    const bottom = rect.bottom + scrollY
    const heading = /^H([1-6])$/.exec(el.tagName)
    const kind = kindOverride || classify(el)
    const node = { top, bottom, heading: heading ? Number(heading[1]) : 0, domIndex, kind }
    if (kind === 'heading') {
      const text = String(el.textContent || '').replace(/\\s+/g, ' ').trim()
      if (text) node.text = text
    }
    if (kind === 'code') {
      const code = el.querySelector('code')
      const cls = code ? String(code.className || '') : ''
      const match = /(?:^|\\s)language-([^\\s]+)/.exec(cls)
      node.lang = match ? match[1] : ''
    }
    if (kind === 'list') node.listTag = el.tagName.toLowerCase()
    if (kind === 'image') return node
    if (kind === 'table') {
      const headerRows = Array.from(el.querySelectorAll(':scope > thead > tr'))
      if (headerRows.length > 0) {
        node.headerHeight = Math.ceil(headerRows.reduce((sum, row) => sum + row.getBoundingClientRect().height, 0))
      }
      const rows = Array.from(el.querySelectorAll(':scope > thead > tr, :scope > tbody > tr, :scope > tfoot > tr, :scope > tr')).map(row => {
        const rowRect = row.getBoundingClientRect()
        return { top: rowRect.top + scrollY, bottom: rowRect.bottom + scrollY, kind: 'table_row' }
      }).filter(row => row.bottom > row.top)
      if (rows.length > 0) {
        node.children = fitChildren(top, bottom, rows)
        return node
      }
    }
    if (el.tagName === 'UL' || el.tagName === 'OL') {
      const items = Array.from(el.children).filter(child => child.tagName === 'LI').map((li, index) => {
        const item = measure(li, domIndex, 'list_item')
        if (item) {
          item.ordinal = el.tagName === 'OL' ? (Number(el.getAttribute('start')) || 1) + index : index + 1
          item.listTag = el.tagName.toLowerCase()
        }
        return item
      }).filter(Boolean)
      if (items.length > 0) {
        node.children = fitChildren(top, bottom, items)
        return node
      }
    }
    if (el.tagName === 'BLOCKQUOTE' || el.tagName === 'DIV' || el.tagName === 'SECTION' || kind === 'list_item') {
      const children = Array.from(el.children).map(child => measure(child, domIndex)).filter(Boolean)
      if (children.length > 0) {
        node.children = fitChildren(top, bottom, children)
        return node
      }
    }
    const lines = logicalLines(el)
    if (lines.length > 0) node.children = fitChildren(top, bottom, lines)
    return node
  }
  const blocks = Array.from(root.children).map((el, index) => measure(el, index)).filter(Boolean)
  blocks.sort((a, b) => a.top - b.top || a.bottom - b.bottom)
  return { height: root.getBoundingClientRect().height, blocks }
})()`
