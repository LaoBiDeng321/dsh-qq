/**
 * 上游事件（OneBot v11 的 notice / request）→ 一行中文 + 归属房间 + 唤醒判定。
 *
 * 和旧版 bridge 的 events.mjs 保持同一套事件键：
 *   group_increase  group_decrease  group_ban  group_admin  friend_recall
 *   group_recall    essence         group_upload           friend_add
 *   group_card      bot_offline     group_msg_emoji_like
 *   notify/poke     notify/profile_like  notify/title  notify/group_name
 *   request/friend  request/group
 * 列表里也可以只写 notice_type（group_ban 之类），或写大类 notify / request。
 */

import fs from 'node:fs'
import { faceText } from '../qq/faces.mjs'

/** 人类可读的短名，日志和面板提示使用。 */
export const EVENT_LABELS = {
    group_increase: '有人入群',
    group_decrease: '有人退群/被踢/群解散',
    group_ban: '禁言与解禁',
    group_admin: '管理员变动',
    friend_recall: '好友撤回消息',
    group_recall: '群消息撤回',
    'notify/poke': '戳一戳',
    essence: '群精华变动',
    group_upload: '群文件上传',
    friend_add: '新好友',
    group_card: '群名片变更',
    bot_offline: '机器人掉线',
    'notify/profile_like': '资料卡点赞',
    'notify/title': '群头衔',
    'notify/group_name': '群名变更',
    group_msg_emoji_like: '群表情回应',
    'request/friend': '加好友申请',
    'request/group': '入群申请/邀请',
}

export const EVENT_KEYS = Object.keys(EVENT_LABELS)

/** 配置页可选的大类写法：notify 覆盖所有 notify/*，request 覆盖所有 request/*。 */
export const EVENT_FAMILY_LABELS = {
    notify: '全部通知事件',
    request: '全部请求事件',
}

/**
 * 这些事本来就来自名单外的人（加好友申请、新好友、资料卡点赞），
 * 或者只有机器人自己知道（掉线）。它们没有可用的「对方私聊」房间，
 * 统一归到主人的私聊里，避免给陌生人开出一条 Agent 会话。
 */
export const OWNER_EVENTS = new Set(['request/friend', 'friend_add', 'notify/profile_like', 'bot_offline'])

export function eventKey(post) {
    if (!post || typeof post !== 'object') return ''
    if (post.post_type === 'notice') {
        const type = String(post.notice_type ?? '')
        if (!type) return ''
        if (type === 'notify') {
            const sub = String(post.sub_type ?? '')
            return sub ? `notify/${sub}` : type
        }
        return type
    }
    if (post.post_type === 'request') {
        const type = String(post.request_type ?? '')
        return type ? `request/${type}` : ''
    }
    return ''
}

/** 事件的朴素养归属：群事件归群，好友侧的事归 user_id 私聊。 */
export function eventRoute(post) {
    if (!post || typeof post !== 'object') return null
    const groupId = post.group_id ? String(post.group_id) : ''
    if (groupId) return { type: 'group', id: groupId }
    const userId = post.user_id ? String(post.user_id) : ''
    if (userId) return { type: 'private', id: userId }
    return null
}

/**
 * 事件最终落到哪个房间，同时做白名单校验。
 * 群事件只认 access.groups；私聊事件只认 access.owners ∪ access.guests；
 * 上面 OWNER_EVENTS 里的陌生人/掉线事件归到第一个主人私聊。
 */
export function eventRoom(post, knobs) {
    const key = eventKey(post)
    if (key === '') return null
    const owners = (knobs?.access?.owners ?? []).map(String).filter(id => id !== '')
    const guests = (knobs?.access?.guests ?? []).map(String).filter(id => id !== '')
    const groups = (knobs?.access?.groups ?? []).map(String).filter(id => id !== '')
    const groupId = post?.group_id ? String(post.group_id) : ''
    if (groupId !== '') {
        if (!groups.includes(groupId)) return null
        return { type: 'group', id: groupId, name: String(post?.group_name ?? '') }
    }
    if (OWNER_EVENTS.has(key)) {
        if (owners.length === 0) return null
        return { type: 'private', id: owners[0], name: '' }
    }
    const userId = post?.user_id ? String(post.user_id) : ''
    if (userId !== '' && (owners.includes(userId) || guests.includes(userId))) return { type: 'private', id: userId, name: '' }
    return null
}

/** 名单里是否包含这个事件。允许完整键、notice_type、大类与前缀写法。 */
export function eventsWanted(list, key) {
    if (!Array.isArray(list) || !key) return false
    const family = key.includes('/') ? key.split('/')[0] : key
    for (const entry of list) {
        if (typeof entry !== 'string') continue
        const name = entry.trim()
        if (!name) continue
        if (name === key || name === family) return true
        if (key.startsWith(`${name}/`)) return true
    }
    return false
}

/**
 * 群事件的指向性：这件事是否发生在机器人身上。
 * - 有主角的事件（戳一戳/头衔/禁言/管理员/入退群/名片）：主角是机器人才算指向机器人；
 * - 房间广播类（撤回/文件/精华/表情回应/群名）：是群里的动静，不算指向机器人；
 * - selfUin 为空（旧调用/自检探针）时不做过滤；私聊事件不走这里，本来就对着机器人说。
 */
export function groupEventTargetsSelf(key, post, selfUin) {
    const self = String(selfUin ?? '')
    if (self === '') return true
    switch (key) {
        case 'notify/poke':
            return String(post?.target_id ?? '') === self
        case 'notify/title':
        case 'group_ban':
        case 'group_admin':
        case 'group_increase':
        case 'group_decrease':
        case 'group_card':
            return String(post?.user_id ?? '') === self
        case 'group_recall':
        case 'group_upload':
        case 'essence':
        case 'group_msg_emoji_like':
        case 'notify/group_name':
            return false
        default:
            return true
    }
}

/**
 * 判断一个上游事件该怎么处理：
 * - wake: true：进入消息节拍器（群聊同时开启醒着窗口和积攒节拍，私聊按 privateGapMs 积攒）
 * - wake: false, reason: cooldown/quiet/log/poke_target/not_addressee：只落到 PendingEvents，等这个房间下一次真实回合再拼进上下文
 * - ref: null, reason: blocked：事件键在名单里，但房间不在白名单 / 无人可归属
 *
 * selfUin：机器人 QQ 号。群事件做指向性过滤：主角是别人的（戳别人、禁言别人等）
 * 和房间广播（表情回应、撤回、文件、精华、群名）都只记录不唤醒。
 */
export function decideEvent(post, knobs, { lastWakeAt = 0, now = Date.now(), quiet = false, selfUin = '' } = {}) {
    const key = eventKey(post)
    if (key === '') return null
    const wakeOn = eventsWanted(knobs?.wake?.on, key)
    const logOn = eventsWanted(knobs?.wake?.log, key)
    if (!wakeOn && !logOn) return null
    const ref = eventRoom(post, knobs)
    if (ref === null) return { key, ref: null, wake: false, wakeOn, logOn, reason: 'blocked', now }
    const cooldownMs = Math.max(0, Number(knobs?.wake?.cooldownMs ?? 30000))
    let wake = wakeOn
    let reason = wakeOn ? 'wake' : 'log'
    if (wake) {
        if (quiet) {
            wake = false
            reason = 'quiet'
        }
        else if (cooldownMs > 0 && lastWakeAt > 0 && now - lastWakeAt < cooldownMs) {
            wake = false
            reason = 'cooldown'
        }
        // 群事件的指向性过滤：主角不是机器人（戳别人、禁言别人等）和房间广播
        // （表情回应、撤回、文件、精华、群名）一律降级为只记录。未传 selfUin 时不做过滤。
        else if (ref.type === 'group' && !groupEventTargetsSelf(key, post, selfUin)) {
            wake = false
            reason = key === 'notify/poke' ? 'poke_target' : 'not_addressee'
        }
    }
    return { key, ref, wake, wakeOn, logOn, reason, now }
}

export function eventRoomKey(ref) {
    return `${ref.type}:${ref.id}`
}

/** 自己戳别人也会收到 notify/poke：群事件看 user_id，私聊事件看 sender_id。 */
export function isSelfPoke(post, selfUin) {
    if (eventKey(post) !== 'notify/poke') return false
    const self = Number(selfUin ?? 0)
    if (!Number.isFinite(self) || self <= 0) return false
    const sender = Number(post?.sender_id ?? post?.user_id ?? 0)
    return Number.isFinite(sender) && sender === self
}

function clockOf(time) {
    const date = time ? new Date(Number(time) * 1000) : new Date()
    if (Number.isNaN(date.getTime())) return '--:--'
    const pad = (value) => String(value).padStart(2, '0')
    return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function sizeText(value) {
    const bytes = Number(value ?? 0)
    if (!Number.isFinite(bytes) || bytes <= 0) return ''
    if (bytes < 1024) return `${bytes}B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`
    return `${(bytes / 1024 / 1024).toFixed(1)}MB`
}

function who(post, field = 'user_id') {
    const value = post?.[field]
    return value ? String(value) : '某人'
}

function operator(post) {
    const value = post?.operator_id ?? post?.operatorId
    return value ? String(value) : ''
}

/**
 * 一行中文，够模型看懂「发生了什么」，不带多余修辞。
 * nameOf：可选，QQ 号 → 名字。给戳一戳这类以 ID 为主角的事件用「名字(ID)」标注，
 * 避免模型只能看到两个裸 QQ 号；查不到名字时保留裸号。
 */
export function describeEvent(post, nameOf = null) {
    const key = eventKey(post)
    const at = clockOf(post?.time)
    const prefix = `[${at}] `
    const sub = String(post?.sub_type ?? '')

    switch (key) {
        case 'group_increase': {
            const how = sub === 'approve' ? '通过申请' : sub === 'invite' ? '被邀请' : '入群'
            const op = operator(post)
            return `${prefix}有人入群：${who(post)}（${how}）${op ? `· 操作者 ${op}` : ''}`
        }
        case 'group_decrease': {
            const op = operator(post)
            const uid = who(post)
            if (sub === 'disband') return `${prefix}群被解散${op ? `（操作者 ${op}）` : ''}`
            if (sub === 'kick_me') return `${prefix}我被踢出群了${op ? `（操作者 ${op}）` : ''}`
            if (sub === 'kick') return `${prefix}${uid} 被踢出群${op ? `（操作者 ${op}）` : ''}`
            return `${prefix}${uid} 退群了${op ? `（操作者 ${op}）` : ''}`
        }
        case 'group_ban': {
            const uid = who(post)
            const op = operator(post)
            const seconds = Number(post?.duration ?? 0)
            const tail = op ? `· 操作者 ${op}` : ''
            return seconds > 0
                ? `${prefix}${uid} 被禁言 ${seconds} 秒 ${tail}`.trim()
                : `${prefix}${uid} 被解除禁言 ${tail}`.trim()
        }
        case 'group_admin':
            return sub === 'unset'
                ? `${prefix}${who(post)} 的管理员被取消`
                : `${prefix}${who(post)} 成为管理员`
        case 'friend_recall':
            return `${prefix}${who(post)} 撤回了一条消息`
        case 'group_recall': {
            const op = operator(post)
            return `${prefix}${who(post)} 撤回了一条群消息${op ? `（操作者 ${op}）` : ''}`
        }
        case 'notify/poke': {
            // 私聊事件里 user_id 是对方（peer），sender_id 才是戳一戳的人；
            // 群事件里 user_id 就是戳一戳的人。优先用 sender_id。
            const label = id => {
                const name = typeof nameOf === 'function' ? String(nameOf(id) ?? '') : ''
                return name !== '' ? `${name}(${id})` : id
            }
            const sender = post?.sender_id ? String(post.sender_id) : who(post)
            const target = who(post, 'target_id')
            const action = post?.action ? `（${post.action}${post?.suffix ? ` ${post.suffix}` : ''}）` : ''
            return `${prefix}${label(sender)} 戳了戳 ${label(target)}${action}`
        }
        case 'essence':
            return sub === 'delete'
                ? `${prefix}取消了消息的群精华`
                : `${prefix}${who(post)} 的消息被设为群精华`
        case 'group_upload': {
            const file = post?.file ?? {}
            return `${prefix}${who(post)} 上传了群文件 ${file.name ?? '未命名'}${file.size ? `（${sizeText(file.size)}）` : ''}`
        }
        case 'friend_add':
            return `${prefix}新好友：${who(post)}`
        case 'group_card':
            return `${prefix}${who(post)} 的群名片改成了「${post?.card_new ?? ''}」`
        case 'bot_offline':
            return `${prefix}机器人掉线：${post?.tag ?? ''} ${post?.message ?? ''}`.trim()
        case 'notify/profile_like':
            return `${prefix}${post?.operator_nick ? `${post.operator_nick}（${post?.operator_id ?? ''}）` : (post?.operator_id ?? who(post))} 赞了资料卡 ${Number(post?.times ?? 1)} 次`
        case 'notify/title':
            return `${prefix}${who(post)} 获得群头衔「${post?.title ?? ''}」`
        case 'notify/group_name':
            return `${prefix}群名改成「${post?.name_new ?? ''}」`
        case 'group_msg_emoji_like': {
            const likes = Array.isArray(post?.likes) ? post.likes : []
            const count = likes.reduce((total, item) => total + Number(item?.count ?? 0), 0) || 1
            // emoji_id 是 QQ 系统表情 ID，显示成 [爱心] 这样的文字名，认不出再退回 [表情N]
            const emoji = likes[0]?.emoji_id ?? ''
            const emojiText = emoji === '' ? '' : ` ${faceText(emoji)}`
            return `${prefix}${who(post)} ${sub === 'remove' ? '撤销了' : '贴了'}表情回应${emojiText} ×${count}`
        }
        case 'request/friend':
            return `${prefix}${who(post)} 申请加好友${post?.comment ? `：${post.comment}` : ''}`
        case 'request/group': {
            const how = sub === 'invite' ? '邀请你入群' : '申请入群'
            return `${prefix}${who(post, 'user_id')} ${how}${post?.comment ? `：${post.comment}` : ''}`
        }
        default:
            return `${prefix}${EVENT_LABELS[key] ?? key}（${key}）`
    }
}

/**
 * 只记录、不唤醒的事件，攒在文件里，等这个房间下一次真的有回合时
 * 一次性拼进提示词。重启插件不丢。
 */
export class PendingEvents {
    constructor(file, { limit = 40 } = {}) {
        this.file = file
        this.limit = Math.max(1, Number(limit) || 40)
        this.store = new Map()
        this.load()
    }

    load() {
        try {
            const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'))
            for (const [key, entries] of Object.entries(raw ?? {})) {
                if (!Array.isArray(entries)) continue
                const kept = entries
                    .map(entry => typeof entry === 'string'
                        ? { line: entry, tag: '', at: 0 }
                        : (entry && typeof entry.line === 'string'
                            ? { line: entry.line, tag: String(entry.tag ?? ''), at: Number(entry.at ?? 0) }
                            : null))
                    .filter(entry => entry !== null && entry.line !== '')
                    .slice(-this.limit)
                if (kept.length) this.store.set(key, kept)
            }
        }
        catch {
            /* 没有文件、或者文件坏了，都从空开始 */
        }
    }

    save() {
        const object = {}
        for (const [key, entries] of this.store) object[key] = entries
        try {
            fs.mkdirSync(fsPathDir(this.file), { recursive: true })
            const tmp = `${this.file}.tmp`
            fs.writeFileSync(tmp, JSON.stringify(object, null, 2))
            fs.renameSync(tmp, this.file)
        }
        catch {
            /* 记事件失败不能拖垮 bridge */
        }
    }

    /** 同一事件在 dedupeMs 内只留一条（高频事件靠它收敛）。 */
    add(routeKeyValue, line, { tag = '', dedupeMs = 0, at = Date.now() } = {}) {
        const entries = this.store.get(routeKeyValue) ?? []
        if (dedupeMs > 0) {
            for (let index = entries.length - 1; index >= 0; index -= 1) {
                const entry = entries[index]
                if (entry.at > 0 && at - entry.at >= dedupeMs) break
                if ((entry.tag ?? '') === tag && stripClock(entry.line) === stripClock(line)) return false
            }
        }
        entries.push({ line, tag, at })
        if (entries.length > this.limit) entries.splice(0, entries.length - this.limit)
        this.store.set(routeKeyValue, entries)
        this.save()
        return true
    }

    take(routeKeyValue) {
        const entries = this.store.get(routeKeyValue) ?? []
        if (entries.length) {
            this.store.delete(routeKeyValue)
            this.save()
        }
        return entries.map(entry => entry.line)
    }

    count(routeKeyValue) {
        return (this.store.get(routeKeyValue) ?? []).length
    }
}

function fsPathDir(file) {
    const index = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'))
    return index > 0 ? file.slice(0, index) : '.'
}

function stripClock(line) {
    return String(line).replace(/^\[[^\]]*\]\s*/, '')
}
