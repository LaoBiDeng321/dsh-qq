import { faceId } from './faces.mjs'

/**
 * 把模型输出的 Markdown 拆成「QQ 里能直接看的纯文本」。
 *
 * DSH 的界面会渲染 Markdown，所以那边一个字都不能动；只有发到 QQ 的这条通道
 * 需要洗一遍——QQ 消息气泡不解析 Markdown，`**粗体**`、`###`、` ``` ` 全都会
 * 原样露出来，看着像乱码。
 *
 * 原则：能去掉的语法都去掉，但正文一个字都不改。宁可留一个多余的符号，
 * 也不要把用户真正想说的话吃掉，所以这里的规则都是「成对出现才动手」，
 * 单独一个星号/下划线（比如 3*4、文件 a_b）保持原样。
 */

/** 代码块：去掉围栏，把内容按原样留下（代码本来就该是这种形状）。 */
function stripFences(text) {
    return text
        .replace(/^[ \t]*```[^\n]*\n([\s\S]*?)^[ \t]*```[ \t]*$/gm, (_, code) => code.replace(/\n+$/, ''))
        .replace(/^[ \t]*```[^\n]*$/gm, '')
        .replace(/^[ \t]*~~~[^\n]*\n([\s\S]*?)^[ \t]*~~~[ \t]*$/gm, (_, code) => code.replace(/\n+$/, ''))
}

export function toPlainText(input) {
    let text = String(input ?? '')
    if (text === '') return ''

    text = text.replace(/\r\n?/g, '\n')
    text = stripFences(text)

    // QQ 表情写成 [捂脸][微笑] 这种相邻方括号时，Markdown 的引用链接规则会把
    // 它们误当成 [文字][引用] 吞掉。先保护目录内的表情标记，清洗完再还原。
    const faceTokens = []
    text = text.replace(/\[([^\[\]\n]+)\](?!\()/g, (match, label) => {
        if (faceId(label) === null) return match
        const index = faceTokens.push(match) - 1
        return `\uE000${index}\uE001`
    })

    // 图片和链接：留文字，链接把地址贴在后面（不然点不了也看不出是啥）。
    text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_, alt) => alt || '')
    text = text.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_, label, url) => (label === url ? url : `${label} ${url}`))
    text = text.replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
    // 裸的尖括号自动链接 <https://x> → https://x
    text = text.replace(/<(https?:\/\/[^>\s]+)>/g, '$1')

    // 引用块：去掉 >，正文照留。
    text = text.replace(/^[ \t]{0,3}>[ \t]?/gm, '')

    // 分隔线 --- *** ___ 整行去掉。
    text = text.replace(/^[ \t]*([-*_])\1{2,}[ \t]*$/gm, '')

    // 标题 ### 前缀去掉。
    text = text.replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, '')

    // 列表：无序换成「· 」，有序保留数字；缩进层级压成两层。
    text = text.replace(/^([ \t]*)[-*+][ \t]+/gm, (_, indent) => `${indent.length >= 2 ? '  ' : ''}· `)
    text = text.replace(/^([ \t]*)(\d{1,3}[.)])[ \t]+/gm, (_, indent, mark) => `${indent.length >= 2 ? '  ' : ''}${mark} `)

    // 任务列表 [ ] / [x]
    text = text.replace(/^([ \t]*· )[ \t]*\[([ xX])\][ \t]+/gm, '$1$2 ')

    // 表格分隔行 |---|---| 去掉；其余行把竖线换成空格。
    text = text.replace(/^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(\|[ \t]*:?-{2,}:?[ \t]*)+\|?[ \t]*\n?/gm, '')
    text = text.replace(/^[ \t]*\|(.+)\|[ \t]*$/gm, (_, row) => row.split('|').map(cell => cell.trim()).filter(cell => cell !== '').join('  '))

    // 成对的行内语法：粗体、斜体、删除线、行内代码。
    text = text.replace(/`{1,2}([^`\n]+)`{1,2}/g, '$1')
    text = text.replace(/\*\*([^*\n]+)\*\*/g, '$1')
    text = text.replace(/(^|[^\w*])\*([^*\n]+)\*(?!\w)/g, '$1$2')
    text = text.replace(/__([^_\n]+)__/g, '$1')
    text = text.replace(/(^|[^\w])_([^_\n]+)_(?!\w)/g, '$1$2')
    text = text.replace(/~~([^~\n]+)~~/g, '$1')

    // HTML 标签（<br> <b> 之类）在 QQ 里也没意义。
    text = text.replace(/<br\s*\/?>/gi, '\n')
    text = text.replace(/<\/?(?:b|i|u|s|em|strong|code|p|div|span|small|sup|sub)\b[^>]*>/gi, '')

    // 反斜杠转义：\* \[ 之类还原成字符本身。
    text = text.replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, '$1')

    // 行尾多余空白清掉，连续空行压成一个。
    text = text.replace(/[ \t]+$/gm, '')
    text = text.replace(/\n{3,}/g, '\n\n')
    text = text.replace(/\uE000(\d+)\uE001/g, (_, index) => faceTokens[Number(index)])
    return text.trim()
}
