import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * 从 SnowLuma 的 fetch_sys_faces 返回值生成 lib/qq/faces.mjs。
 * 用法：node dsh-qq/scripts/build_faces.mjs <catalog.json>
 * catalog.json 至少要有 { data: { packs: [...] } } 或 { packs: [...] }。
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const input = process.argv[2]
if (input === undefined) {
    console.error('usage: node build_faces.mjs <fetch_sys_faces.json>')
    process.exit(2)
}

const payload = JSON.parse(fs.readFileSync(input, 'utf8'))
const catalog = payload.data ?? payload
const packs = Array.isArray(catalog.packs) ? catalog.packs : []

const names = new Map()
const aliases = new Map()
const superIds = new Set()
for (const pack of packs) {
    for (const emoji of pack.emojis ?? []) {
        if (!/^\d+$/.test(String(emoji.q_sid ?? ''))) continue
        const id = String(Number(emoji.q_sid))
        if (emoji.is_super === true) superIds.add(Number(id))
        const name = String(emoji.q_des ?? '').replace(/^\//, '').trim()
        if (name === '') continue
        if (names.has(id) && names.get(id) !== name) {
            console.error(`id ${id}: ${names.get(id)} vs ${name}`)
            process.exit(1)
        }
        names.set(id, name)
        for (const alias of emoji.emoji_name_alias ?? []) {
            const text = String(alias).trim()
            if (text === '') continue
            if (!aliases.has(id)) aliases.set(id, new Set())
            aliases.get(id).add(text)
        }
    }
}

const canonical = new Set(names.values())
const sortedIds = [...names.keys()].sort((a, b) => Number(a) - Number(b))
const quote = value => `'${String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`

const lines = []
lines.push('/**')
lines.push(' * QQ 原生系统表情的 ID 与文字名称对照。')
lines.push(' *')
lines.push(' * 由 scripts/build_faces.mjs 从 SnowLuma 的 fetch_sys_faces 目录生成，共 ' + sortedIds.length + ' 个数字 ID。')
lines.push(' * 同名条目（如超级表情和 QQ 黄脸）合并为一个 ID；出站同名时优先取较小的经典 ID。')
lines.push(' * 入站把 face 段显示成 [捂脸] 这样的文字，出站再把 [捂脸] 还原成 QQ face 段。')
lines.push(' */')
lines.push('')
lines.push('export const FACE_NAMES = Object.freeze({')
for (const id of sortedIds) {
    lines.push(`    ${id}: ${quote(names.get(id))},`)
}
lines.push('})')
lines.push('')
lines.push('export const FACE_ALIASES = Object.freeze({')
for (const id of sortedIds) {
    const ownName = names.get(id)
    const list = [...(aliases.get(id) ?? [])]
        .filter(alias => alias !== ownName && !canonical.has(alias))
        .sort()
    if (list.length === 0) continue
    lines.push(`    ${id}: [${list.map(quote).join(', ')}],`)
}
lines.push('})')
lines.push('')
lines.push('/** SnowLuma 会按超级表情格式（CommonElem 37）发送的表情 ID；混排时需降级成小表情保住文字。 */')
lines.push('export const SUPER_FACE_IDS = new Set([' + [...superIds].sort((a, b) => a - b).join(', ') + '])')
lines.push('')
lines.push('const IDS = new Map()')
lines.push('')
lines.push('/** 名称统一用 NFKC + 小写比较，[DOGE] 和 [doge] 都能认。 */')
lines.push('function keyOf(label) {')
lines.push("    return String(label ?? '').normalize('NFKC').trim().toLowerCase()")
lines.push('}')
lines.push('')
lines.push('for (const [id, name] of Object.entries(FACE_NAMES)) {')
lines.push('    const key = keyOf(name)')
lines.push('    if (!IDS.has(key)) IDS.set(key, Number(id))')
lines.push('}')
lines.push('for (const [id, list] of Object.entries(FACE_ALIASES)) {')
lines.push('    for (const alias of list) {')
lines.push('        const key = keyOf(alias)')
lines.push('        if (!IDS.has(key)) IDS.set(key, Number(id))')
lines.push('    }')
lines.push('}')
lines.push('')
lines.push('/** QQ face ID → 中文名称；目录里没有的 ID 返回 null。 */')
lines.push('export function faceName(id) {')
lines.push("    const key = String(id ?? '').trim()")
lines.push('    return Object.hasOwn(FACE_NAMES, key) ? FACE_NAMES[key] : null')
lines.push('}')
lines.push('')
lines.push('/** 文字名称（含目录别名）→ QQ face ID；不认识的名称返回 null。 */')
lines.push('export function faceId(label) {')
lines.push('    return IDS.get(keyOf(label)) ?? null')
lines.push('}')
lines.push('')
lines.push('/** 入站显示：已知 ID 显示成 [捂脸]，未知 ID 保持旧的 [表情N]。 */')
lines.push('export function faceText(id) {')
lines.push('    const name = faceName(id)')
lines.push('    if (name !== null) return `[${name}]`')
lines.push("    const raw = String(id ?? '').trim()")
lines.push("    return raw === '' ? '[表情]' : `[表情${raw}]`")
lines.push('}')
lines.push('')
lines.push('const FACE_TOKEN = /\\[([^\\[\\]\\n]{1,20})\\]/g')
lines.push('')
lines.push('/**')
lines.push(' * 把文本拆成普通文字和已知表情标记。只认目录里的名称/别名；未知的 [xxx] 原样保留，')
lines.push(' * 所以普通方括号内容不会被误改成表情。')
lines.push(' */')
lines.push('export function splitFaceTokens(text) {')
lines.push('    const source = String(text ?? \'\')')
lines.push('    const tokens = []')
lines.push('    let cursor = 0')
lines.push('    for (const match of source.matchAll(FACE_TOKEN)) {')
lines.push('        const id = faceId(match[1])')
lines.push('        if (id === null) continue')
lines.push('        const plain = source.slice(cursor, match.index)')
lines.push("        if (plain !== '') tokens.push({ type: 'text', text: plain })")
lines.push("        tokens.push({ type: 'face', id, name: faceName(id), text: match[0] })")
lines.push('        cursor = match.index + match[0].length')
lines.push('    }')
lines.push('    const rest = source.slice(cursor)')
lines.push("    if (rest !== '') tokens.push({ type: 'text', text: rest })")
lines.push('    return tokens')
lines.push('}')
lines.push('')
lines.push('/**')
lines.push(' * 文本 → OneBot 消息。没有已知表情标记时原样返回字符串；有时返回段数组，')
lines.push(' * 每个 [捂脸] 变成 { type: "face", data: { id: "264" } }。')
lines.push(' */')
lines.push('export function toOneBotMessage(text) {')
lines.push("    if (typeof text !== 'string') return text")
lines.push('    const tokens = splitFaceTokens(text)')
lines.push("    if (!tokens.some(token => token.type === 'face')) return text")
lines.push("    const hasText = tokens.some(token => token.type === 'text' && token.text.trim() !== '')")
lines.push('    return tokens.map(token => (')
lines.push("        token.type === 'face'")
lines.push("            ? { type: 'face', data: { id: String(token.id), ...(hasText && SUPER_FACE_IDS.has(token.id) ? { large: false } : {}) } }")
lines.push("            : { type: 'text', data: { text: token.text } }")
lines.push('    ))')
lines.push('}')
lines.push('')
lines.push('/**')
lines.push(' * 长行切气泡时的安全切点：宁可切在表情标记前面，也不把一个 [捂脸] 拆成两半。')
lines.push(' */')
lines.push('export function faceSafeCut(text, size) {')
lines.push('    const source = String(text ?? \'\')')
lines.push('    const limit = Math.max(1, Number(size) || 0)')
lines.push('    if (source.length <= limit) return source.length')
lines.push('    let used = 0')
lines.push('    for (const token of splitFaceTokens(source)) {')
lines.push('        const length = token.text.length')
lines.push('        if (used + length <= limit) {')
lines.push('            used += length')
lines.push('            continue')
lines.push('        }')
lines.push('        if (used > 0) return used')
lines.push("        return token.type === 'face' ? length : limit")
lines.push('    }')
lines.push('    return used')
lines.push('}')
lines.push('')

const output = path.join(root, 'lib', 'faces.mjs')
fs.writeFileSync(output, lines.join('\n'), 'utf8')
console.log(`wrote ${output}: ${sortedIds.length} ids, ${aliases.size} ids with aliases`)
