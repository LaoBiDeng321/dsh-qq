import { describe, log } from '../log.mjs'

const pad2 = (n) => String(n).padStart(2, '0')

/** yyyy:mm:dd,hh:min:s —— 本地时间，和 QQ 上看到的一致。 */
function stamp(time) {
    const d = new Date(time)
    return `${d.getFullYear()}:${pad2(d.getMonth() + 1)}:${pad2(d.getDate())},${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
}

/**
 * 发给大模型的每一行都带时间 + 身份。
 * 私聊：[yyyy:mm:dd,hh:min:s][用户昵称]：消息
 * 群聊：[yyyy:mm:dd,hh:min:s][群号:群昵称][用户昵称]：消息
 */
export function formatLine(ref, nick, text, time = Date.now()) {
    const head = `[${stamp(time)}]`
    if (ref.type === 'group') return `${head}[${ref.id}:${ref.name ?? ''}][${nick}]：${text}`
    return `${head}[${nick}]：${text}`
}

/**
 * 消息节奏器：私聊积攒，群聊打包。
 * - 群聊（打包）：被 @ / 触发名唤醒时先把触发这条放进待打包队列，醒着窗口与打包节拍同时从此刻开始；
 *   到第一个 groupTriggerMs（或窗口结束）才统一打包发给模型，不再是触发当下立刻发。
 *   醒着窗口内继续把普通群消息收进待打包队列，每隔 groupTriggerMs 打包一次，次数 = ceil(groupAwakeMs / groupTriggerMs)。
 *   普通消息不续杯；窗口内再次被直接唤醒则清空旧闹钟、重置窗口与打包节拍。
 *   不设醒着窗口（groupAwakeMs <= 0）时，触发消息仍在 groupTriggerMs 后打包一次。
 * - 私聊（积攒）：没有唤醒概念，每条都先积攒；最后一条之后 privateGapMs 内没再发消息，才把这批积攒的消息发给模型。
 *   如果这期间对方正在输入/讲话（OneBot notify/input_status），积攒计时往后推，等输入状态结束（throttle：超过 inputStatusTtlMs 没有新状态）后再重新从零计 privateGapMs。
 */
export class MessageBuffer {
    constructor({ getKnobs, flush, now = () => Date.now(), setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = id => clearTimeout(id) }) {
        this.getKnobs = getKnobs
        this.flush = flush // (ref, text, imageParts) => Promise
        this.now = now
        this.setTimer = setTimer
        this.clearTimer = clearTimer
        this.states = new Map()
    }

    key(ref) { return `${ref.type}:${ref.id}` }

    state(ref) {
        const key = this.key(ref)
        let s = this.states.get(key)
        if (s === undefined) {
            s = { ref, type: ref.type, buffer: [], timers: [], windowUntil: 0, busyUntil: 0 }
            this.states.set(key, s)
        }
        return s
    }

    clearTimers(s) {
        for (const timer of s.timers) this.clearTimer(timer)
        s.timers = []
    }

    isAwake(ref) {
        const s = this.states.get(this.key(ref))
        return s !== undefined && this.now() < s.windowUntil
    }

    /**
     * 给私聊积攒挂上闹钟：到 max(now, busyUntil) + privateGapMs 才发。
     * busyUntil 是“对方还在输入/讲话”的截止时刻；对方状态续期时重新挂表，状态结束后从那时重新起算。
     */
    armPrivate(s, now = this.now()) {
        this.clearTimers(s)
        const gap = Math.max(1000, Number(this.getKnobs(s.ref)?.wake?.privateGapMs ?? 15000))
        const wait = Math.max(now, s.busyUntil) - now + gap
        s.timers.push(this.setTimer(() => {
            s.timers = []
            if (s.busyUntil > this.now()) {
                this.armPrivate(s)
                return
            }
            s.busyUntil = 0
            const batch = s.buffer.splice(0)
            if (batch.length > 0) this.dispatch(s, batch)
        }, wait))
        return { gap, wait }
    }

    /**
     * 对方输入状态（SnowLuma 私聊 notice/notify/sub_type=input_status）：
     * event_type 1=正在输入，3=正在讲话（录音）。QQ 不会专门推一条“停止输入”，
     * 所以每次状态把忙碌期续到 now + inputStatusTtlMs；TTL 内没有新状态就当作对方停手，
     * 从那时起重新计 privateGapMs。返回是否被当作忙碌状态采纳。
     */
    noteInputStatus(ref, eventType, now = this.now()) {
        if (ref?.type !== 'private') return false
        const type = Number(eventType)
        if (type !== 1 && type !== 3) return false
        const s = this.state(ref)
        const ttl = Math.max(1000, Number(this.getKnobs(ref)?.wake?.inputStatusTtlMs ?? 10000))
        s.busyUntil = now + ttl
        if (s.buffer.length > 0) {
            const { wait } = this.armPrivate(s, now)
            const kind = type === 3 ? '讲话' : '输入'
            log('buffer: 对方正在' + kind, ref.id, `${s.buffer.length} 条`, `改在 ${Math.round(wait / 100) / 10}s 后发`)
        }
        return true
    }

    dispatch(s, entries) {
        if (entries.length === 0) return
        let text = entries.map(entry => entry.line).join('\n')
        const parts = entries.flatMap(entry => entry.imageParts ?? [])
        // 单批消息太多时给模型塞一句提醒，让它发张图活跃气氛（阈值可配，<=0 关闭）。
        const hintAfter = Number(this.getKnobs(s.ref)?.wake?.stickerHintAfter ?? 5)
        if (hintAfter > 0 && entries.length > hintAfter) {
            const scene = s.type === 'private'
                ? `刚才一下子积攒了 ${entries.length} 条消息`
                : `刚才一下子打包了 ${entries.length} 条消息，群里有点热闹`
            text += '\n\n[系统提示：' + scene + '，你可以发张图活跃一下气氛继续潜水或接着话题，用 sticker_random 抽一张图看看，合适就用 sticker_send(path=返回路径) 发出来活跃气氛，不合适就 sticker_remove 删掉重抽。]'
            log('buffer: 注入发图提示', s.type, s.ref.id, `${entries.length} 条`)
        }
        const action = s.type === 'private' ? '积攒发送' : '打包发送'
        log(`buffer: ${action}`, s.type, s.ref.id, `${entries.length} 条`, text.slice(0, 60).replace(/\n/g, ' '))
        void Promise.resolve(this.flush(s.ref, text, parts))
            .catch(error => log(`buffer: ${action}失败`, describe(error)))
    }

    async push(ref, entry, { wake = false } = {}) {
        const s = this.state(ref)
        const now = this.now()

        if (s.type === 'private') {
            s.buffer.push(entry)
            // 消息已经发出来了：之前收到的“正在输入”状态作废，从这条起重新计 privateGapMs。
            s.busyUntil = 0
            const { gap, wait } = this.armPrivate(s, now)
            const extra = wait > gap ? `（对方正在输入，顺延 ${Math.round((wait - gap) / 100) / 10}s）` : ''
            log('buffer: 私聊积攒', ref.id, `${s.buffer.length} 条`, `${Math.round(wait / 100) / 10}s 后统一发送${extra}`)
            return
        }

        // 群聊（打包）
        if (wake) {
            this.clearTimers(s)
            // 触发当下不再立刻发给模型：触发这条先进待打包队列，
            // 醒着窗口与打包节拍同时从此刻起跑，到了打包时间再统一打包。
            s.buffer.push(entry)
            const awakeMs = Math.max(0, Number(this.getKnobs(ref)?.wake?.groupAwakeMs ?? 120000))
            const triggerMs = Math.max(1000, Number(this.getKnobs(ref)?.wake?.groupTriggerMs ?? 60000))
            if (awakeMs <= 0) {
                // 不设醒着窗口：只把这次触发按一个打包周期打包一次，期间不接收普通群消息。
                s.windowUntil = 0
                s.timers.push(this.setTimer(() => {
                    this.dispatch(s, s.buffer.splice(0))
                }, triggerMs))
                log('buffer: 群被唤醒', ref.id, `不设醒着窗口，${triggerMs / 1000}s 后打包一次`)
                return
            }
            s.windowUntil = now + awakeMs
            const count = Math.ceil(awakeMs / triggerMs)
            for (let k = 1; k <= count; k += 1) {
                const at = Math.min(k * triggerMs, awakeMs)
                s.timers.push(this.setTimer(() => {
                    const batch = s.buffer.splice(0)
                    if (batch.length > 0) this.dispatch(s, batch)
                    if (at >= awakeMs) s.windowUntil = 0
                }, at))
            }
            log('buffer: 群被唤醒', ref.id, `窗口 ${awakeMs / 1000}s`, `${count} 次打包`, `首次 ${Math.min(triggerMs, awakeMs) / 1000}s 后`)
            return
        }

        if (now < s.windowUntil) {
            s.buffer.push(entry)
            log('buffer: 群待打包', ref.id, `${s.buffer.length} 条`)
        }
        // 窗口外且没被唤醒的群消息：不发给模型
    }

    disposeAll() {
        for (const s of this.states.values()) this.clearTimers(s)
        this.states.clear()
    }
}
