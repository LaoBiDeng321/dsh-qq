import fs from 'node:fs'
import path from 'node:path'

export const QUIET_BACKLOG_FILE = 'quiet-backlog.json'
/** 免打扰期间每个房间最多积攒的条数；超出时丢最旧的，并在唤醒提示里注明省略了多少条。 */
export const QUIET_BACKLOG_LIMIT = 500

function normalize_ref(ref) {
    if (ref === null || typeof ref !== 'object') return null
    const type = ref.type === 'group' || ref.type === 'private' ? ref.type : ''
    const id = String(ref.id ?? '').trim()
    if (type === '' || id === '') return null
    return { type, id, name: String(ref.name ?? '') }
}

function room_key(ref) {
    return `${ref.type}:${ref.id}`
}

/**
 * 免打扰期间收到的消息先攒在这里，等这个房间醒来（作息·起床唤醒，或免打扰结束后的兜底唤醒）
 * 再整批取走，拼到唤醒提示的正文后面。
 *
 * 条目带行文本（已含时间与身份）和可选的 imageParts（图片附件）。imageParts 只在内存里保留，
 * 落盘只存文本行，插件重启后能从文件恢复文本，图片退化为文本里的 [图片 id]。
 */
export class QuietBacklog {
    constructor({ file = null, limit = QUIET_BACKLOG_LIMIT } = {}) {
        this.file = typeof file === 'string' && file !== '' ? file : null
        this.limit = Math.max(1, Math.trunc(Number(limit)) || QUIET_BACKLOG_LIMIT)
        this.rooms = new Map()
        if (this.file !== null) this.load()
    }

    load() {
        try {
            const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'))
            for (const [key, value] of Object.entries(raw ?? {})) {
                const ref = normalize_ref(value?.ref)
                if (ref === null || room_key(ref) !== key) continue
                const entries = []
                for (const entry of Array.isArray(value?.entries) ? value.entries : []) {
                    if (!entry || typeof entry.line !== 'string' || entry.line === '') continue
                    entries.push({ line: entry.line, at: Number(entry.at ?? 0) || 0, imageParts: [] })
                }
                const overflow = Math.max(0, entries.length - this.limit)
                const kept = overflow > 0 ? entries.slice(overflow) : entries
                if (kept.length === 0) continue
                this.rooms.set(key, {
                    ref,
                    entries: kept,
                    omitted: Math.max(0, Number(value?.omitted ?? 0) || 0) + overflow,
                })
            }
        }
        catch {
            /* 没有文件、或者文件坏了，都从空开始 */
        }
    }

    save() {
        if (this.file === null) return
        const object = {}
        for (const [key, room] of this.rooms) {
            object[key] = {
                ref: { type: room.ref.type, id: room.ref.id, name: room.ref.name ?? '' },
                entries: room.entries.map(entry => ({ line: entry.line, at: entry.at })),
                omitted: room.omitted,
            }
        }
        try {
            fs.mkdirSync(path.dirname(this.file), { recursive: true })
            const tmp = `${this.file}.tmp`
            fs.writeFileSync(tmp, JSON.stringify(object, null, 2))
            fs.renameSync(tmp, this.file)
        }
        catch {
            /* 积压记账失败不能拖垮消息入口 */
        }
    }

    count(ref) {
        const target = normalize_ref(ref)
        if (target === null) return 0
        const room = this.rooms.get(room_key(target))
        return room === undefined ? 0 : room.entries.length
    }

    omitted(ref) {
        const target = normalize_ref(ref)
        if (target === null) return 0
        const room = this.rooms.get(room_key(target))
        return room === undefined ? 0 : room.omitted
    }

    refs() {
        return [...this.rooms.values()]
            .filter(room => room.entries.length > 0)
            .map(room => ({ type: room.ref.type, id: room.ref.id, name: room.ref.name ?? '' }))
    }

    /** 收一条消息进积压，返回该房间当前积压条数。 */
    push(ref, entry, now = Date.now()) {
        const target = normalize_ref(ref)
        if (target === null) return 0
        const key = room_key(target)
        let room = this.rooms.get(key)
        if (room === undefined) {
            room = { ref: target, entries: [], omitted: 0 }
            this.rooms.set(key, room)
        }
        if (target.name !== '') room.ref.name = target.name
        const line = typeof entry?.line === 'string' ? entry.line : ''
        if (line === '') return room.entries.length
        const imageParts = Array.isArray(entry?.imageParts)
            ? entry.imageParts.filter(part => part !== null && part !== undefined)
            : []
        room.entries.push({ line, at: Number(entry?.at ?? now) || now, imageParts })
        const overflow = room.entries.length - this.limit
        if (overflow > 0) {
            room.entries.splice(0, overflow)
            room.omitted += overflow
        }
        this.save()
        return room.entries.length
    }

    /** 取走并清空某个房间的积压；没有积压返回空数组。 */
    take(ref) {
        const target = normalize_ref(ref)
        if (target === null) return []
        const key = room_key(target)
        const room = this.rooms.get(key)
        if (room === undefined) return []
        this.rooms.delete(key)
        this.save()
        return room.entries
    }
}
