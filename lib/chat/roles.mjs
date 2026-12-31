/** QQ 会话角色：管理员（owners）与访客（guests）。群聊里所有人一律按访客处理。 */
export const ROLE_ADMIN = 'admin'
export const ROLE_GUEST = 'guest'

/** 两种角色对应的宿主 Agent 预设 id（dsh-qq 的 cordis.patch.yml 里注册）。 */
export const PRESET_ADMIN = 'qq-chat'
export const PRESET_GUEST = 'qq-chat-guest'

/** 两种角色对应的宿主权限预设名：管理员全放行，访客只读兜底（访客预设本身不挂文件/shell 工具）。 */
export const PERMISSION_ADMIN = 'danger-full-access'
export const PERMISSION_GUEST = 'read-only'

function ids(value) {
    return (Array.isArray(value) ? value : []).map(item => String(item).trim()).filter(Boolean)
}

/** 根据当前配置判定这个聊天房间的角色。私聊看名单，群聊永远是访客。 */
export function role_of(knobs, ref) {
    if (ref?.type !== 'private') return ROLE_GUEST
    const id = String(ref.id ?? '').trim()
    if (ids(knobs?.access?.owners).includes(id)) return ROLE_ADMIN
    return ROLE_GUEST
}

/** 这个私聊 QQ 是否在允许名单里（管理员或访客）。 */
export function private_allowed(knobs, id) {
    const text = String(id ?? '').trim()
    if (text === '') return false
    return ids(knobs?.access?.owners).includes(text) || ids(knobs?.access?.guests).includes(text)
}

/** 这个私聊 QQ 是否是管理员。 */
export function is_admin_id(knobs, id) {
    return ids(knobs?.access?.owners).includes(String(id ?? '').trim())
}

export function preset_for(role) {
    return role === ROLE_ADMIN ? PRESET_ADMIN : PRESET_GUEST
}

export function permission_for(role) {
    return role === ROLE_ADMIN ? PERMISSION_ADMIN : PERMISSION_GUEST
}
