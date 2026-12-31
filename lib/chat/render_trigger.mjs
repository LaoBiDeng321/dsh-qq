// 围栏代码块：开围栏行只能带 info string；同一行里还有反引号的是行内代码，不算代码块。
const FENCE_OPEN = /^\s{0,3}(?:(`{3,})[^`]*|(~{3,}).*)$/
const FENCE_CLOSE = /^\s{0,3}(`{3,}|~{3,})\s*$/
const TABLE_DELIMITER_CELL = /^:?-+:?$/

// 行首的有序列表项：1. / 1) / 1） / 1、；小数点后的数字不算（如 1.5）。
const ORDERED_ITEM = /^\s{0,3}\d{1,3}(?:[.．](?:\s+|[^\d\s])|[)）、]\s*)\S/
// 行首的无序列表项：Markdown 的 - / * / +，以及常见圆点符号。
const UNORDERED_ITEM = /^\s{0,3}(?:[-*+]\s+|[•·・∙●○◦▪▫]\s*)\S/

function openFenceOf(line) {
    const open = FENCE_OPEN.exec(line)
    if (open === null) return null
    const marker = open[1] ?? open[2]
    return { char: marker[0], length: marker.length }
}

function closesFence(line, fence) {
    const close = FENCE_CLOSE.exec(line)
    return close !== null && close[1][0] === fence.char && close[1].length >= fence.length
}

/** 按未转义的竖线切分表格行，去掉首尾可选的外框竖线。 */
function splitTableRow(line) {
    const text = String(line ?? '').trim()
    if (!text.includes('|')) return null
    let body = text
    if (body.startsWith('|')) body = body.slice(1)
    if (body.endsWith('|') && !body.endsWith('\\|')) body = body.slice(0, -1)
    const cells = []
    let cell = ''
    for (let i = 0; i < body.length; i += 1) {
        const ch = body[i]
        if (ch === '\\' && i + 1 < body.length) {
            cell += ch + body[i + 1]
            i += 1
            continue
        }
        if (ch === '|') {
            cells.push(cell.trim())
            cell = ''
            continue
        }
        cell += ch
    }
    cells.push(cell.trim())
    return cells
}

/**
 * 判断模型回复里有没有明显的 Markdown 列表，用来决定是否直接渲染成图片。
 * 只看行首列表标记，忽略围栏代码块内的内容；一条明确的列表项也会触发。
 */
export function hasMarkdownList(markdown) {
    let fence = null
    for (const line of String(markdown ?? '').split(/\r?\n/)) {
        if (fence === null) {
            const open = openFenceOf(line)
            if (open !== null) {
                fence = open
                continue
            }
        }
        else {
            if (closesFence(line, fence)) fence = null
            continue
        }
        if (ORDERED_ITEM.test(line) || UNORDERED_ITEM.test(line)) return true
    }
    return false
}

/**
 * 判断模型回复里有没有 Markdown 表格：表头行 + 下一行全是 ---/:---:/---: 的分隔行。
 * 普通句子里出现竖线不算；围栏代码块里的内容不算。
 */
export function hasMarkdownTable(markdown) {
    const lines = String(markdown ?? '').split(/\r?\n/)
    let fence = null
    for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i]
        if (fence === null) {
            const open = openFenceOf(line)
            if (open !== null) {
                fence = open
                continue
            }
        }
        else {
            if (closesFence(line, fence)) fence = null
            continue
        }
        if (!line.includes('|')) continue
        const header = splitTableRow(line)
        const delimiter = splitTableRow(lines[i + 1])
        if (header === null || delimiter === null) continue
        if (!header.some(cell => cell !== '')) continue
        if (header.length !== delimiter.length) continue
        if (!delimiter.every(cell => TABLE_DELIMITER_CELL.test(cell))) continue
        return true
    }
    return false
}

/** 判断模型回复里有没有围栏代码块（``` 或 ~~~）；单反引号/同一行闭合的行内代码不算。 */
export function hasMarkdownCodeBlock(markdown) {
    for (const line of String(markdown ?? '').split(/\r?\n/)) {
        if (openFenceOf(line) !== null) return true
    }
    return false
}

/** 回复里出现列表、表格或代码块这类块级 Markdown 时，整段渲染成图片发送。 */
export function hasMarkdownBlock(markdown) {
    return hasMarkdownList(markdown) || hasMarkdownTable(markdown) || hasMarkdownCodeBlock(markdown)
}
