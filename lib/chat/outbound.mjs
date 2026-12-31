import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, log } from '../log.mjs'
import { toBase64File } from '../qq/stickers.mjs'
import { toPlainText } from '../qq/plain.mjs'
import { renderMarkdownImages } from '../render/render.mjs'
import { chunksOf, splitLines } from './message_rules.mjs'
import { hasMarkdownBlock } from './render_trigger.mjs'

export function createOutbound({ bot, stateDir, knobsFor, renderImage = renderMarkdownImages }) {
    /** 发一张本地图片；有配文就先发字再发图。 */
    const sendImage = async (ref, file, text = '') => {
        try {
            const localKnobs = knobsFor(ref)
            if (String(text) !== '') await bot.send(ref, localKnobs.reply?.plainMarkdown === false ? String(text) : toPlainText(text))
            // SnowLuma 的 OneBot 层走 segment.data 取字段（segmentPayload 会把 data 摊平），
            // 原来把 base64 字符串直接塞进 data，摊平后 image 段一个字段都没有，就报
            // 1400「requires a file/url source or a complete fast-upload fingerprint」。
            const isRemote = /^https?:\/\//i.test(String(file))
            const segment = { type: 'image', data: { file: isRemote ? String(file) : toBase64File(file) } }
            const action = ref.type === 'group' ? 'send_group_msg' : 'send_private_msg'
            const params = ref.type === 'group'
                ? { group_id: Number(ref.id), message: [segment] }
                : { user_id: Number(ref.id), message: [segment] }
            const result = await bot.call(action, params, 60000)
            const messageId = Number(result?.message_id ?? 0) || 0
            log('out: 图片', ref.type, ref.id, isRemote ? String(file) : path.basename(file), `message_id=${messageId}`)
            return messageId
        }
        catch (error) {
            log('out: 图片发送失败', describe(error))
            // 失败要如实抛给调用方（send_image 工具要报没发出去、不能回 ok:true 骗模型），
            // 不能再吞成 0——以前 message_id=0 被当成发送成功。
            throw error
        }
    }

    /** 撤回本机器人刚发的一条消息（OneBot delete_msg）。 */
    const recall = async (ref, messageId) => {
        await bot.call('delete_msg', { message_id: Number(messageId) }, 15000)
        log('out: 撤回', ref.type, ref.id, messageId)
        return true
    }

    /** 戳一戳（OneBot send_poke 自动路由：群聊戳成员，私聊戳对方）。 */
    const poke = async (ref, userId) => {
        const params = ref.type === 'group'
            ? { group_id: Number(ref.id), user_id: Number(userId) }
            : { user_id: Number(userId ?? ref.id) }
        await bot.call('send_poke', params, 15000)
        log('out: 戳一戳', ref.type, ref.id, params.user_id)
        return true
    }

    /** 发一个本地文件（走上传接口，不是消息段）。 */
    const sendFile = async (ref, file, name) => {
        try {
            await bot.sendFile(ref, file, name)
            log('out: 文件', ref.type, ref.id, name ?? path.basename(file))
            return true
        }
        catch (error) {
            log('out: 文件发送失败', describe(error))
            throw error
        }
    }

    const sendTextParts = async (ref, parts) => {
        for (const part of parts) {
            try {
                await bot.send(ref, part)
                log('out:', ref.type, ref.id, part.slice(0, 40).replace(/\n/g, ' '))
            }
            catch (error) { log('out: 发送失败', describe(error)) }
        }
    }

    /**
     * 工作型长回复（原始分行分块数超过 maxBubbles）不走气泡：用 markdown-it + 本机 Chrome/Edge 无头模式
     * 渲染成每张不超过约 1100px 高的 PNG 直接发图，避免 QQ 因字太小/图太长看不清。
     * 渲染失败或一张都没发出去时返回 false，交给文字路径兜底。
     */
    const deliverMarkdownImage = async (ref, markdown, localKnobs) => {
        let files = []
        const render = localKnobs?.render ?? {}
        try {
            files = await renderImage(markdown, {
                outputDir: path.join(os.tmpdir(), 'dsh-qq-rendered'),
                baseHref: `${pathToFileURL(stateDir).href}/`,
                theme: render.theme,
                width: render.width,
                maxPageHeight: render.maxPageHeight,
                fontSize: render.fontSize,
                paginate: render.paginate,
                paginateMode: render.paginateMode,
            })
        } catch (error) {
            log('out: Markdown 渲染成图片失败，回退文字', describe(error))
            return false
        }
        let sent = 0
        for (const file of files) {
            let messageId = 0
            try { messageId = await sendImage(ref, file) }
            catch { messageId = 0 }
            if (messageId === 0) break
            sent += 1
        }
        if (sent === 0) {
            log('out: Markdown 图片一张都没发出去，回退文字', `${files.length} 张`)
            return false
        }
        if (sent < files.length) log('out: Markdown 图片发送不完整', `${sent}/${files.length}`)
        log('out: 回复已渲染为图片', ref.type, ref.id, `${sent} 张`)
        return true
    }

    const deliver = async (ref, text) => {
        const localKnobs = knobsFor(ref)
        const raw = String(text ?? '').trim()
        if (raw === '') return
        const chunkChars = Number(localKnobs.reply?.chunkChars ?? 1200)
        const maxBubbles = Number(localKnobs.reply?.maxBubbles ?? 5)
        // QQ 气泡不认 Markdown：文字路径发出去之前按开关洗成纯文本（DSH 界面那边是另一条通道，不受影响）。
        const plainMarkdown = localKnobs.reply?.plainMarkdown !== false
        const plain = plainMarkdown ? toPlainText(raw) : raw
        // 图片只在「Markdown 转纯文本」关闭时起效：原始分行分块数超过气泡上限，或回复里有列表、表格、围栏代码块 → 按原始 Markdown 渲染成图片发。
        const overBubbleLimit = splitLines(raw, chunkChars).length > maxBubbles
        const containsBlock = hasMarkdownBlock(raw)
        if (!plainMarkdown && maxBubbles > 0 && (overBubbleLimit || containsBlock)) {
            if (await deliverMarkdownImage(ref, raw, localKnobs)) return
        }
        await sendTextParts(ref, chunksOf(plain, chunkChars, maxBubbles))
    }

    return { sendImage, recall, poke, sendFile, sendTextParts, deliverMarkdownImage, deliver }
}
