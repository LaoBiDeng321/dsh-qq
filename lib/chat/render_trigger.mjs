const FENCE_OPEN = /^\s{0,3}(`{3,}|~{3,})/
const FENCE_CLOSE = /^\s{0,3}(`{3,}|~{3,})\s*$/

// 行首的有序列表项：1. / 1) / 1） / 1、；小数点后的数字不算（如 1.5）。
const ORDERED_ITEM = /^\s{0,3}\d{1,3}(?:[.．](?:\s+|[^\d\s])|[)）、]\s*)\S/
// 行首的无序列表项：Markdown 的 - / * / +，以及常见圆点符号。
const UNORDERED_ITEM = /^\s{0,3}(?:[-*+]\s+|[•·・∙●○◦▪▫]\s*)\S/

/**
 * 判断模型回复里有没有明显的 Markdown 列表，用来决定是否直接渲染成图片。
 * 只看行首列表标记，忽略围栏代码块内的内容；一条明确的列表项也会触发。
 */
export function hasMarkdownList(markdown) {
    let fence = null
    for (const line of String(markdown ?? '').split(/\r?\n/)) {
        if (fence === null) {
            const open = FENCE_OPEN.exec(line)
            if (open !== null) {
                fence = { char: open[1][0], length: open[1].length }
                continue
            }
        }
        else {
            const close = FENCE_CLOSE.exec(line)
            if (close !== null && close[1][0] === fence.char && close[1].length >= fence.length) fence = null
            continue
        }
        if (ORDERED_ITEM.test(line) || UNORDERED_ITEM.test(line)) return true
    }
    return false
}
