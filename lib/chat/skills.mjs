import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

/** 一份技能就是一个 markdown 文件：`personas\<人设>\skills\<id>.md`。 */
export function skillsDir(personaRoot) {
    return path.join(personaRoot, 'skills')
}

function titleOf(text, fallback) {
    const line = text.split('\n').find(row => row.trim() !== '') ?? ''
    const heading = line.replace(/^#+\s*/, '').trim()
    return heading === '' ? fallback : heading
}

/** 读出这个人设可取用的所有技能（不看启用名单）。 */
export function listSkills(personaRoot) {
    const dir = skillsDir(personaRoot)
    if (!existsSync(dir)) return []
    return readdirSync(dir)
        .filter(name => name.toLowerCase().endsWith('.md'))
        .sort()
        .map((name) => {
            const file = path.join(dir, name)
            let text = ''
            try { text = readFileSync(file, 'utf8') } catch { text = '' }
            const id = name.slice(0, -3)
            return { id, file, title: titleOf(text, id), body: text.trim(), bytes: text.length }
        })
        .filter(skill => skill.body !== '')
}

/**
 * 拼进系统提示的技能段落。
 * `enabled` 为空数组表示全部启用（人设包里还没写名单时的默认行为）。
 */
export function renderSkills(personaRoot, enabled = null) {
    const all = listSkills(personaRoot)
    const picked = Array.isArray(enabled) && enabled.length > 0
        ? all.filter(skill => enabled.includes(skill.id))
        : all
    if (picked.length === 0) return ''
    const blocks = picked.map(skill => `### 技能：${skill.title}\n${skill.body}`)
    return `[你有这些技能，按需使用]\n\n${blocks.join('\n\n')}`
}
