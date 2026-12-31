import { CODE_CONTINUATION_HEIGHT, CONTEXT_HEADING_HEIGHT, DEFAULT_MAX_PAGE_HEIGHT, LIST_CONTINUATION_HEIGHT, normalizePaginateMode } from './render_theme.mjs'

export function cleanBlocks(blocks, depth = 0) {
    return (Array.isArray(blocks) ? blocks : [])
        .filter(block => Number.isFinite(block?.top) && Number.isFinite(block?.bottom) && block.bottom > block.top)
        .map(block => {
            const out = {
                top: Math.max(0, block.top),
                bottom: Math.max(block.top, block.bottom),
                heading: Number.isInteger(block?.heading) && block.heading >= 1 && block.heading <= 6 ? block.heading : 0,
            }
            for (const key of ['kind', 'lang', 'text', 'domIndex', 'ordinal', 'listTag', 'headerHeight']) {
                if (block[key] !== undefined) out[key] = block[key]
            }
            if (depth < 16 && Array.isArray(block.children) && block.children.length > 0) {
                out.children = cleanBlocks(block.children, depth + 1)
            }
            return out
        })
        .filter(block => !block.children || block.children.length > 0)
}

export function atom_reserve_of(unit, top) {
    const source = unit?.source
    if (!source || typeof source.kind !== 'string') return null
    if (!(Number(source.top) < top - 0.5)) return null
    if (source.kind === 'table') {
        const height = Math.ceil(Math.max(0, Number(source.headerHeight) || 0))
        if (height <= 0) return null
        return { height, item: { type: 'table_head', domIndex: source.domIndex ?? -1, height } }
    }
    if (source.kind === 'code') {
        return {
            height: CODE_CONTINUATION_HEIGHT,
            item: { type: 'code_lang', text: String(source.lang || ''), domIndex: source.domIndex ?? -1 },
        }
    }
    if (source.kind === 'list') {
        return {
            height: LIST_CONTINUATION_HEIGHT,
            item: {
                type: 'list_continue',
                ordinal: Math.max(0, Number(unit.ordinal) || 0),
                listTag: source.listTag === 'ol' ? 'ol' : 'ul',
                domIndex: source.domIndex ?? -1,
            },
        }
    }
    return null
}

export function atom_reserve_cap(block) {
    if (!block || typeof block.kind !== 'string') return 0
    if (block.kind === 'table') return Math.ceil(Math.max(0, Number(block.headerHeight) || 0))
    if (block.kind === 'code') return CODE_CONTINUATION_HEIGHT
    if (block.kind === 'list') return LIST_CONTINUATION_HEIGHT
    return 0
}

export function max_atom_reserve(list) {
    let max = 0
    for (const block of list) max = Math.max(max, atom_reserve_cap(block))
    return max
}

export function context_height_of(context) {
    return (Array.isArray(context) ? context.length : 0) * CONTEXT_HEADING_HEIGHT
}

export function make_page_with_context(top, contentHeight, context = [], decorations = [], atomHeight = 0) {
    const cleanContext = Array.isArray(context) ? context.filter(item => item && typeof item.text === 'string' && item.text !== '') : []
    const contextHeight = context_height_of(cleanContext)
    const decorationHeight = contextHeight + Math.max(0, Number(atomHeight) || 0)
    const page = { top, height: Math.ceil(contentHeight) + decorationHeight }
    if (decorationHeight > 0) {
        page.contentHeight = Math.ceil(contentHeight)
        page.decorationHeight = decorationHeight
    }
    if (cleanContext.length > 0) page.context = cleanContext.map(item => ({ level: item.level, text: item.text }))
    if (Array.isArray(decorations) && decorations.length > 0) page.decorations = decorations
    return page
}

/**
 * 优先整块打包；整块比一页还高时，递归拆到它的子块（列表项、段落行、表格行）再打包，
 * 只有拆到叶子仍然超过一页（例如超长表格行）才按页高均分。页面边界落在块之间的空隙中点，
 * 后一页不会把前一页最后一行或前一个块再截进来。
 */
function paginateRange(list, rangeTop, rangeBottom, max, options = {}) {
    const unitLimit = Math.max(40, max - Math.max(0, Number(options.maxDecorationHeight) || 0))
    const units = []
    const expand = (blocks, depth, source = null, inheritedOrdinal = 0) => {
        for (const block of blocks) {
            const blockSource = depth === 0 ? block : source
            const ordinal = Number.isFinite(block.ordinal) ? block.ordinal : inheritedOrdinal
            if (blockSource?.kind === 'image' || block.bottom - block.top <= unitLimit + 0.01) {
                units.push({ top: block.top, bottom: block.bottom, heading: block.heading, source: blockSource, ordinal })
                continue
            }
            if (depth < 16 && Array.isArray(block.children) && block.children.length > 0) {
                expand(block.children, depth + 1, blockSource, ordinal)
                continue
            }
            // 叶子仍然超页：均分，避免最后剩一条一两个像素的碎页。
            const count = Math.max(1, Math.ceil((block.bottom - block.top) / unitLimit))
            const step = (block.bottom - block.top) / count
            for (let index = 0; index < count; index += 1) {
                units.push({
                    top: block.top + index * step,
                    bottom: index === count - 1 ? block.bottom : block.top + (index + 1) * step,
                    heading: index === 0 ? block.heading : 0,
                    source: blockSource,
                    ordinal,
                })
            }
        }
    }
    expand(list, 0)
    if (units.length === 0) return []

    const cut = (index) => {
        if (index >= units.length - 1) return Math.max(rangeBottom, units[units.length - 1].bottom)
        return Math.round((units[index].bottom + units[index + 1].top) / 2)
    }
    const pages = []
    let start = 0
    while (start < units.length) {
        const firstUnit = units[start]
        let top = start === 0 ? Math.floor(rangeTop) : cut(start - 1)
        const contextAnswer = options.contextForPage
            ? options.contextForPage({ pageIndex: pages.length, top, firstUnit })
            : null
        const context = Array.isArray(contextAnswer?.headings) ? contextAnswer.headings : []
        const atom = atom_reserve_of(firstUnit, top)
        const reserve = context_height_of(context) + (atom ? atom.height : 0)
        const capacity = Math.max(40, max - reserve)
        if (cut(start) - top > capacity) {
            const ownTop = Math.max(top, Math.floor(firstUnit.top))
            if (cut(start) - ownTop <= capacity || firstUnit.bottom - ownTop <= capacity) top = ownTop
        }
        let end = start
        while (end + 1 < units.length && cut(end + 1) - top <= capacity) end += 1
        let bottom = Math.min(cut(end), top + capacity)
        bottom = Math.max(bottom, Math.ceil(units[end].bottom))
        if (bottom - top > 8) {
            pages.push(make_page_with_context(
                top,
                Math.ceil(bottom - top),
                context,
                atom ? [atom.item] : [],
                atom ? atom.height : 0,
            ))
        }
        start = end + 1
    }
    return pages
}

/** 相邻块之间的换页位置：落在两个块的空隙中点，保证不重不漏。 */
function blockCut(list, index, height) {
    if (index >= list.length - 1) return height
    return Math.round((list[index].bottom + list[index + 1].top) / 2)
}

/**
 * 按标题层级把顶层块组织成一棵树：h2 挂到最近的 h1 下，h3 挂到最近的 h2 下，依此类推；
 * 每个节点同时记录自己的起始/结束块，以及第一个子标题之前直属的块（标题行与导语）。
 */
function buildHeadingTree(list) {
    const root = { level: 0, start: 0, directEnd: -1, end: -1, children: [] }
    const stack = [root]
    for (let index = 0; index < list.length; index += 1) {
        const level = list[index].heading
        if (level > 0) {
            while (stack.length > 1 && stack[stack.length - 1].level >= level) stack.pop()
            const parent = stack[stack.length - 1]
            const node = { level, start: index, directEnd: index, end: index, children: [] }
            parent.children.push(node)
            stack.push(node)
        } else {
            const current = stack[stack.length - 1]
            if (current.children.length === 0) current.directEnd = index
        }
    }
    const finalize = (node) => {
        for (const child of node.children) finalize(child)
        node.end = node.children.length > 0 ? node.children[node.children.length - 1].end : node.directEnd
    }
    finalize(root)
    return root
}

/**
 * 按标题树分页：一个子树能完整放进一页，就独占一张（即使页面没填满，也不拿后面的兄弟子树来凑）；
 * 子树超过页高才拆成它的带头子树逐棵处理，直到没有下级标题的叶子，再按 DOM 子块（段落行、
 * 列表项、表格行）拆。父标题和导语会尽量跟第一棵带头子树放在一起，放不下才单独成页，不丢内容。
 * blocks 里的 heading 是标题层级（h1=1 … h6=6，非标题为 0 或缺省）；children 可选。
 * paginateMode 默认 strict（原子整棵独占）；pack_siblings 允许同一父节点下完整子树及拆分后的
 * 尾页按顺序贪心拼接，但不拆开任何完整子树。
 */
export function paginateByHeadings(blocks, totalHeight, maxHeight = DEFAULT_MAX_PAGE_HEIGHT, paginateMode = 'strict') {
    const max = Math.max(200, Math.floor(Number(maxHeight) || DEFAULT_MAX_PAGE_HEIGHT))
    const mode = normalizePaginateMode(paginateMode)
    const list = cleanBlocks(blocks)
    const height = Math.max(Number(totalHeight) || 0, list.length > 0 ? list[list.length - 1].bottom : 0)
    if (height <= 0 || list.length === 0) return []
    const root = buildHeadingTree(list)
    const boundaryBefore = (index) => index <= 0 ? 0 : blockCut(list, index - 1, height)
    const boundaryAfter = (index) => index >= list.length - 1 ? height : blockCut(list, index, height)
    const headingOf = (node) => {
        if (node.level <= 0) return null
        const text = String(list[node.start]?.text ?? '').trim()
        return text === '' ? null : { level: node.level, text }
    }
    const content_height_of = (page) => Number.isFinite(page?.contentHeight) ? page.contentHeight : page.height
    const deco_height_of = (page) => {
        const contextHeight = context_height_of(page?.context)
        return Math.max(0, (Number(page?.decorationHeight) || 0) - contextHeight)
    }

    const paginateSlice = (slice, top, bottom, ancestors, ownerHeading) => {
        const lastContext = [...ancestors, ...(ownerHeading ? [ownerHeading] : [])]
        const maxDecorationHeight = context_height_of(lastContext) + max_atom_reserve(slice)
        return paginateRange(slice, top, bottom, max, {
            maxDecorationHeight,
            contextForPage: ({ pageIndex }) => ({
                headings: pageIndex === 0 ? ancestors : lastContext,
            }),
        })
    }

    const paginateNode = (node, ancestors = []) => {
        const top = boundaryBefore(node.start)
        const bottom = boundaryAfter(node.end)
        const span = bottom - top
        const contextHeight = context_height_of(ancestors)
        if (span > 8 && span + contextHeight <= max + 0.01) {
            return [make_page_with_context(top, Math.ceil(span), ancestors)]
        }
        const nodeHeading = headingOf(node)
        const childAncestors = [...ancestors, ...(nodeHeading ? [nodeHeading] : [])]
        if (node.children.length === 0) {
            return paginateSlice(list.slice(node.start, node.end + 1), top, bottom, ancestors, nodeHeading)
        }

        const firstChild = node.children[0]
        const childPages = []
        if (mode !== 'pack_siblings') {
            for (const child of node.children) childPages.push(...paginateNode(child, childAncestors))
        } else {
            let group = []
            const flushGroup = () => {
                if (group.length === 0) return
                const groupContextHeight = context_height_of(childAncestors)
                let groupStart = group[0].start
                let groupEnd = group[0].end
                let groupTop = boundaryBefore(groupStart)
                const emit = () => {
                    const groupBottom = boundaryAfter(groupEnd)
                    childPages.push(make_page_with_context(groupTop, Math.ceil(groupBottom - groupTop), childAncestors))
                }
                for (const child of group.slice(1)) {
                    const candidateBottom = boundaryAfter(child.end)
                    if (candidateBottom - groupTop + groupContextHeight <= max + 0.01) {
                        groupEnd = child.end
                    } else {
                        emit()
                        groupStart = child.start
                        groupEnd = child.end
                        groupTop = boundaryBefore(groupStart)
                    }
                }
                emit()
                group = []
            }
            const tryAppendToLast = (child) => {
                const last = childPages[childPages.length - 1]
                if (!last) return false
                const lastContentBottom = last.top + content_height_of(last)
                const added = boundaryAfter(child.end) - lastContentBottom
                if (added <= 0 || last.height + added > max + 0.01) return false
                if (Number.isFinite(last.contentHeight)) {
                    last.contentHeight = Math.ceil(last.contentHeight + added)
                    last.height = Math.ceil(last.contentHeight + (Number(last.decorationHeight) || 0))
                } else {
                    last.height = Math.ceil(last.height + added)
                }
                return true
            }
            for (const child of node.children) {
                const childTop = boundaryBefore(child.start)
                const childBottom = boundaryAfter(child.end)
                const atomic = childBottom - childTop + context_height_of(childAncestors) <= max + 0.01
                if (atomic) {
                    if (tryAppendToLast(child)) continue
                    if (group.length === 0) {
                        group = [child]
                        continue
                    }
                    const groupTop = boundaryBefore(group[0].start)
                    if (childBottom - groupTop + context_height_of(childAncestors) <= max + 0.01) {
                        group.push(child)
                    } else {
                        flushGroup()
                        group = [child]
                    }
                } else {
                    flushGroup()
                    childPages.push(...paginateNode(child, childAncestors))
                }
            }
            flushGroup()
        }

        const pages = []
        const leadEnd = firstChild.start - 1
        if (leadEnd >= node.start) {
            const leadBottom = boundaryAfter(leadEnd)
            const firstPage = childPages[0]
            const mergedContextHeight = context_height_of(ancestors)
            if (firstPage) {
                const mergedContentHeight = Math.ceil((leadBottom - top) + content_height_of(firstPage))
                const atomHeight = deco_height_of(firstPage)
                if (mergedContentHeight + mergedContextHeight + atomHeight <= max + 0.01) {
                    childPages[0] = make_page_with_context(
                        top,
                        mergedContentHeight,
                        ancestors,
                        firstPage.decorations || [],
                        atomHeight,
                    )
                } else {
                    pages.push(...paginateSlice(list.slice(node.start, firstChild.start), top, leadBottom, ancestors, nodeHeading))
                    pages.push(...childPages)
                    return pages
                }
            } else {
                pages.push(...paginateSlice(list.slice(node.start, firstChild.start), top, leadBottom, ancestors, nodeHeading))
            }
        }
        pages.push(...childPages)
        return pages
    }
    return paginateNode(root)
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
