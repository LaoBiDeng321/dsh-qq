const PAD2 = value => String(value).padStart(2, '0')

/** 与 QQ 消息行一致：本地时间 yyyy:mm:dd,hh:min:s。 */
export function chat_time_stamp(time = Date.now()) {
    const date = new Date(time)
    return `${date.getFullYear()}:${PAD2(date.getMonth() + 1)}:${PAD2(date.getDate())},${PAD2(date.getHours())}:${PAD2(date.getMinutes())}:${PAD2(date.getSeconds())}`
}

/**
 * 唤醒提示词的聊天抬头：[时间][群聊|私聊][身份]。
 * 群聊身份是「群号:群名」，私聊身份是「QQ号:昵称」；名称暂时未知时只保留号码。
 */
export function format_chat_header(ref, time = Date.now()) {
    const is_group = ref?.type === 'group'
    const kind = is_group ? '群聊' : '私聊'
    const id = String(ref?.id ?? '').trim()
    const name = String(ref?.name ?? '').trim()
    const identity = name === '' ? id : (id === '' ? name : `${id}:${name}`)
    return `[${chat_time_stamp(time)}][${kind}]${identity === '' ? '' : `[${identity}]`}`
}

/** 在提示词最前面加上当前时间和聊天类型的抬头。 */
export function with_chat_header(ref, prompt, time = Date.now()) {
    const header = format_chat_header(ref, time)
    const body = String(prompt ?? '')
    return body === '' ? header : `${header}\n${body}`
}
