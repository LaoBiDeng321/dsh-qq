import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { describe, log } from '../log.mjs'
import { sniffExt } from '../qq/stickers.mjs'

export const OUTBOUND_KEY = Symbol.for('dsh-qq.outbound')

/**
 * 宿主 tools.register() 要的是 defineTool() 产出的形状：parameters 是 JSON Schema，
 * output 至少给 { schema, render }。这里补一层薄封装，省得插件去 import 宿主内部包。
 */
/**
 * 宿主的 output.render 必须返回 ContentBlock[]（[dsh-tools contracts.ts:21]
 * `render(args, value): ContentBlock[]`）。这里各工具的 render 写的是字符串，
 * 字符串一旦当成 content 交给宿主就会在下游 `content.some(...)` 处炸掉，
 * 所以统一在注册口兜成 content 数组。
 */
function toContent(rendered) {
    if (Array.isArray(rendered)) return rendered
    if (rendered === null || rendered === undefined) return []
    return [{ type: 'text', text: typeof rendered === 'string' ? rendered : JSON.stringify(rendered) }]
}

export function asTool(spec) {
    const render = spec.output?.render ?? ((args, value) => (typeof value === 'string' ? value : JSON.stringify(value ?? null)))
    const tool = {
        name: spec.name,
        description: spec.description,
        parameters: spec.parameters,
        timeoutMs: spec.timeoutMs,
        output: {
            schema: spec.output?.schema ?? { type: 'object' },
            render: (args, value) => toContent(render(args, value)),
        },
        async execute(args, exec) {
            return spec.execute(args, exec)
        },
    }
    // 工具结果里带图：宿主 dsh-tools 在 result.content 上认 {type:'image', attachment}。
    // 附件必须由 attachments.saveImages() 存出来，此时还不知道图片字节，
    // 所以存图动作放在 execute 里（拿到 exec/attachments 后），这里只把已存好的
    // attachment 从 result 里挑出来交给宿主。
    if (typeof spec.projectContent === 'function') {
        tool.projectContent = (exec, result) => spec.projectContent(exec, result)
    }
    return tool
}

/**
 * 投影门：execute 时把 { value, fallbackContent, content } 记在 exec 上，
 * projectContent 时只有结果仍是那条、内容也没被别人改过，才换上带图的 content。
 * 这是 dsh-mcp-client 的同一套办法——防止把图投到别人的结果上。
 * 用 WeakMap 而不是在 exec 上挂字段，是因为 exec 会被 deepFreeze。
 */
const toolProjections = new WeakMap()
export function rememberProjection(exec, value, fallbackContent, imageContent) {
    toolProjections.set(exec, { value, fallbackContent, imageContent })
}
export function projectContent(exec, result) {
    const projection = toolProjections.get(exec)
    if (projection === undefined) return undefined
    toolProjections.delete(exec)
    if (result.isError) return undefined
    if (JSON.stringify(result.value) !== JSON.stringify(projection.value)) return undefined
    if (JSON.stringify(result.content) !== JSON.stringify(projection.fallbackContent)) return undefined
    return projection.imageContent
}

// 每轮收尾超时默认关闭（reply.turnTimeoutMs = 0）；>0 时才启用，避免长任务被硬切。

const MEDIA_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' }

/**
 * 把一张本地图存成宿主附件，供工具结果里带图给模型看。
 * 只有当前模型声明了图像输入才存——否则白存一份还占空间。
 * 失败一律降级返回 null，工具照常发送、只是模型看不到画面。
 */
export async function admitImageForModel(ctx, exec, file) {
    try {
        const store = ctx.attachments ?? ctx.get?.('attachments')
        if (store === undefined || typeof store.saveImages !== 'function') return null
        const routed = exec.agent?.session?.requestHeader?.()?.config
        const provider = routed?.provider ?? exec.agent?.options?.provider
        const model = routed?.model ?? exec.agent?.options?.model
        const llm = ctx.llm ?? ctx.get?.('llm')
        if (provider !== undefined && model !== undefined && llm !== undefined) {
            const info = await llm.resolveModelInfo(provider, model, exec.signal)
            if (info?.inputModalities !== undefined && !info.inputModalities.includes('image')) return null
        }
        const buffer = fs.readFileSync(file)
        const mediaType = MEDIA_TYPES[sniffExt(buffer)]
        if (mediaType === undefined) return null
        const refs = await store.saveImages([{ data: new Uint8Array(buffer), mediaType, name: path.basename(file) }])
        return refs[0] ?? null
    }
    catch (error) {
        log('tools: 图片附件降级', describe(error))
        return null
    }
}

export function makeUserMessage(text, extraParts = []) {
    const parts = [{ type: 'text', text }, ...extraParts]
    return Object.freeze({
        id: randomUUID(),
        role: 'user',
        content: Object.freeze(parts.map(part => Object.freeze(part))),
        source: Object.freeze({ kind: 'plugin:dsh-qq' }),
    })
}

export function messageText(message) {
    if (message === null || message === undefined) return ''
    const parts = Array.isArray(message.content) ? message.content : []
    return parts
        .filter(part => part?.type === 'text' && typeof part.text === 'string')
        .map(part => part.text)
        .join('\n')
        .trim()
}
