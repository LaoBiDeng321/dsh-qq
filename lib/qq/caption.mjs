import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { describe, log } from '../log.mjs'
import { sniffExt } from './stickers.mjs'

const PROMPT = '这是一张表情包素材。用一句话写清楚画面：谁、在做什么、什么表情，画面上有没有字。只输出这句话，20 字以内，不加句号，不要解释。'

const MEDIA_TYPES = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    bmp: 'image/bmp',
}

/**
 * 批量给表情库补描述：一次开一个专用会话，逐张图问模型「这是啥」。
 * 只在插件配置开了 caption.enabled 时跑；一次最多处理 batch 张，下次启动接着来。
 */
export class Captioner {
    constructor(ctx, { stickers, cwd, sessionId = null, batch = 60, gapMs = 250 }) {
        this.ctx = ctx
        this.stickers = stickers
        this.cwd = cwd
        this.sessionId = sessionId ?? `qq-caption-${Date.now().toString(36)}`
        this.batch = batch
        this.gapMs = gapMs
        this.running = false
    }

    async admit(entry) {
        const file = this.stickers.fileOf(entry)
        const buffer = fs.readFileSync(file)
        const mediaType = MEDIA_TYPES[sniffExt(buffer)]
        if (mediaType === undefined || typeof this.ctx.attachments?.admitPromptContent !== 'function') return null
        const parts = await this.ctx.attachments.admitPromptContent([
            { type: 'image', mediaType, data: buffer.toString('base64'), name: `${entry.id}.${mediaType.split('/')[1]}` },
        ])
        return parts.find(part => part?.type === 'image') ?? null
    }

    /** 等这一轮结束，拿最后的助手文本。ctx.on 返回的是解绑函数（cordis 约定）。 */
    waitTurn(session) {
        return new Promise((resolve, reject) => {
            let text = ''
            let settled = false
            const finish = (result, error) => {
                if (settled) return
                settled = true
                clearTimeout(timer)
                try { off() } catch { /* ignore */ }
                if (error) reject(error)
                else resolve(result)
            }
            const timer = setTimeout(() => finish(null, new Error('打标超时（120 秒）')), 120_000)
            const handler = (eventSession, event) => {
                if (eventSession?.id !== session?.id) return
                if (event?.type === 'assistant/message') {
                    const content = event.data?.message?.content ?? []
                    const said = content.filter(part => part?.type === 'text').map(part => part.text).join('')
                    if (said.trim() !== '') text = said.trim()
                    return
                }
                if (event?.type === 'turn/end') finish({ text, reason: event.data?.reason ?? null })
            }
            const off = this.ctx.on('session/event', handler)
        })
    }

    async run() {
        if (this.running) return { skipped: true }
        const pending = this.stickers.missingCaption(this.batch)
        if (pending.length === 0) {
            log('caption: 没有待打标的图')
            return { done: true, left: 0 }
        }
        this.running = true
        log(`caption: 开始 ${pending.length} 张，会话 ${this.sessionId}`)
        let agent = null
        let done = 0
        let failed = 0
        try {
            fs.mkdirSync(this.cwd, { recursive: true })
            const session = await this.ctx.agents.create({
                sessionId: this.sessionId,
                meta: { cwd: this.cwd },
                agentOptions: { provider: 'deepseek-official', model: 'deepseek-flash' },
                setup: async (agentCtx) => {
                    await this.ctx.agentPresets.mount(agentCtx, undefined)
                    agentCtx.tools.guard(() => ({ kind: 'deny', reason: '打标会话不需要工具', source: 'plugin:dsh-qq/caption' }))
                },
            })
            agent = session.agent
            await agent.whenIdle()
            for (const entry of pending) {
                try {
                    const part = await this.admit(entry)
                    if (part === null) {
                        failed += 1
                        continue
                    }
                    const message = Object.freeze({
                        id: randomUUID(),
                        role: 'user',
                        content: Object.freeze([{ type: 'image', attachment: part.attachment }, { type: 'text', text: PROMPT }]),
                        source: Object.freeze({ kind: 'plugin:dsh-qq/caption' }),
                    })
                    const waiting = this.waitTurn(agent.session)
                    await agent.followup(message)
                    const { text } = await waiting
                    const caption = String(text).replace(/[\r\n]+/g, ' ').replace(/[。.!！?？]+$/g, '').trim().slice(0, 40)
                    if (caption === '') {
                        failed += 1
                    }
                    else {
                        this.stickers.setCaption(entry.id, caption)
                        done += 1
                    }
                }
                catch (error) {
                    failed += 1
                    log('caption: 单张失败', entry.id, describe(error))
                }
                if ((done + failed) % 10 === 0) {
                    log(`caption: 进度 ${done + failed}/${pending.length}（成功 ${done} 失败 ${failed}，剩余 ${this.stickers.unlabelledCount()}）`)
                }
                if (this.gapMs > 0) await new Promise(resolve => setTimeout(resolve, this.gapMs))
            }
            log(`caption: 本轮结束 成功 ${done} 失败 ${failed} 剩余 ${this.stickers.unlabelledCount()}`)
        }
        catch (error) {
            log('caption: 中断', describe(error))
        }
        finally {
            this.running = false
            try { await agent?.cancel?.() } catch { /* ignore */ }
        }
        return { done, failed, left: this.stickers.unlabelledCount() }
    }
}

export { path }
