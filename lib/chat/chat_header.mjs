const PAD2 = value => String(value).padStart(2, '0')

/** 与 QQ 消息行一致：本地时间 yyyy:mm:dd,hh:min:s。 */
export function chat_time_stamp(time = Date.now()) {
    const date = new Date(time)
    return `${date.getFullYear()}:${PAD2(date.getMonth() + 1)}:${PAD2(date.getDate())},${PAD2(date.getHours())}:${PAD2(date.getMinutes())}:${PAD2(date.getSeconds())}`
}

function header_parts(options) {
    return {
        time: options?.time !== false,
        chatType: options?.chatType !== false,
        identity: options?.identity !== false,
    }
}

/**
 * 唤醒提示词的聊天抬头：[时间][群聊|私聊][身份]。
 * 三部分都可单独关闭，默认全部开启。
 * 群聊身份是「群号:群名」，私聊身份是「QQ号:昵称」；名称暂时未知时只保留号码。
 */
export function format_chat_header(ref, time = Date.now(), options = {}) {
    const parts = header_parts(options)
    const is_group = ref?.type === 'group'
    const kind = is_group ? '群聊' : '私聊'
    const id = String(ref?.id ?? '').trim()
    const name = String(ref?.name ?? '').trim()
    const identity = name === '' ? id : (id === '' ? name : `${id}:${name}`)
    const segments = []
    if (parts.time) segments.push(`[${chat_time_stamp(time)}]`)
    if (parts.chatType) segments.push(`[${kind}]`)
    if (parts.identity && identity !== '') segments.push(`[${identity}]`)
    return segments.join('')
}

/** 在提示词最前面加上配置允许的抬头；三部分全关时原样返回。 */
export function with_chat_header(ref, prompt, time = Date.now(), options = {}) {
    const header = format_chat_header(ref, time, options)
    const body = String(prompt ?? '')
    if (header === '') return body
    return body === '' ? header : `${header}\n${body}`
}
