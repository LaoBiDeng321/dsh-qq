import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, log } from '../log.mjs'

const REGION_BEGIN = '<!-- channel-qq:begin -->'
const REGION_END = '<!-- channel-qq:end -->'
const REGION_NOTE = '<!-- 本区由 dsh-qq 插件自动维护（同步时覆盖区内手工修改） -->'
const PLACEHOLDER = /\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g

/** 渠道说明：工作区里这份 AGENTS.md 只讲「这目录是干什么的、能写什么」。人设走系统提示。 */
const CHANNEL_NOTE = `# QQ 聊天工作区

这个目录由 dsh-qq 自动创建：一个 QQ 聊天在这里跑一轮，会话也挂在这个目录上。
人设和「会做哪些事」由插件每轮直接注入系统提示（来源 \`personasRoot/<人设>\\\`），不在这里重复。
这个目录里你可以写两样东西：\`notes.md\`——想记住的事按行追加进去，下次还在；可选的 \`dsh-qq.json\`——只对这个聊天生效的配置覆盖（只写要改的字段，没写的沿用公共配置）。
不需要为了回一条消息去列目录、读源码或翻别的文件夹。`

function renderTemplate(template, vars) {
    const body = template.endsWith('\n') ? template.slice(0, -1) : template
    return body.replace(PLACEHOLDER, (whole, key) => (Object.hasOwn(vars, key) ? String(vars[key]) : whole))
}

export function personaVars(knobs) {
    const owner = knobs.access?.owners?.[0] ?? ''
    return { master: owner, masterName: '伙伴', self: knobs.onebot?.botUin ?? '' }
}

/** 这个人设的包目录：`personas\<人设>`（唯一来源，不再有 qq-persona 副本）。 */
export function personaRoot(knobs) {
    const name = String(knobs?.persona ?? '').trim()
    const base = String(knobs?.personasRoot ?? '').replace(/\\/g, '/')
    return path.join(base, name)
}

/** 人设正文（占位符已替换）。 */
export function renderPersonaText(knobs) {
    const file = path.join(personaRoot(knobs), 'instruction', 'behavior.txt')
    try { return renderTemplate(readFileSync(file, 'utf8'), personaVars(knobs)) }
    catch (error) {
        log('persona: 读不到模板', file, describe(error))
        return ''
    }
}

/** `persona.json` 里的技能启用名单；没写就当全启用。 */
export function enabledSkills(knobs) {
    try {
        const parsed = JSON.parse(readFileSync(path.join(personaRoot(knobs), 'persona.json'), 'utf8'))
        return Array.isArray(parsed?.skills) ? parsed.skills.map(String) : null
    }
    catch { return null }
}

/**
 * 工作区里的 AGENTS.md 只留渠道说明（人设/技能改由插件注入系统提示，避免同一段文字进提示词两遍）。
 */
export function ensurePersona(cwd, knobs) {
    // 这个文件归插件所有：人设/技能在系统提示里，这里只放渠道说明和 notes 约定。
    const file = path.join(cwd, 'AGENTS.md')
    const next = `${REGION_BEGIN}\n${REGION_NOTE}\n\n${CHANNEL_NOTE}\n${REGION_END}\n`
    let current = ''
    try { current = readFileSync(file, 'utf8') } catch { current = '' }
    if (next === current) return true
    try {
        mkdirSync(cwd, { recursive: true })
        const tmp = `${file}.tmp-${process.pid}`
        writeFileSync(tmp, next, 'utf8')
        renameSync(tmp, file)
        log('persona: 已更新', file, `(${CHANNEL_NOTE.length} 字)`)
        return true
    }
    catch (error) {
        log('persona: 写 AGENTS.md 失败', describe(error))
        return false
    }
}

export function chatDir(root, ref, persona = 'default') {
    const dir = path.join(root, persona, `${ref.type}-${ref.id}`)
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    return dir
}
