import fs from 'node:fs'
import path from 'node:path'
import { describe, log } from '../log.mjs'
import { asTool, projectContent, rememberProjection } from './chat_helpers.mjs'

export function installStickerTools(self, agentCtx, ref, options = {}) {
    // 宿主是 `tool.execute(args, exec)` 这样调的，进到 spec.execute 里的 this 是 spec 本身，
    // 不是 ChatBridge，所以方法内的依赖必须从闭包拿。
    const guest = options.guest === true
    const text = description => ({ type: 'string', description })
    // sticker_random 的统一说明文案：render 和投影 fallbackText 共用同一常量，保证逐字一致；
    // 不再塞进 value，避免模型 inspect(value) 的 JSON 里把同一段说明再抄一遍。
    const RANDOM_NOTE = '这是抽到的图，还没发到 QQ。多模态模型请看图：合适表情就 send_image(path=此路径) 发出去；截图/照片/宣传图等非表情就 sticker_remove(id=此文件名) 删掉再重抽。'
    const stickers = self.stickers
    const total = () => {
        try { return stickers.count() }
        catch { return 0 }
    }

    agentCtx.tools.register(asTool({
        name: 'sticker_search',
        description: '在收藏区（用户让你收藏、点名保存起来的表情图）里找图。用户具体点名要某张图时走这里——按用户描述的名字/意思检索。mode=keyword 用文件名关键词匹配（快，默认）；mode=rag 用多模态向量算语义相似（慢，需要预先算过向量，没算过会自动退回关键词）。收藏区以外的图（inbox 原图库）不在这里。',
        parameters: {
            type: 'object',
            properties: {
                query: text('你想表达的意思，例如「无语」「开心」「撒娇」'),
                limit: { type: 'integer', description: '返回几张，默认 5，最多 12' },
                mode: { type: 'string', enum: ['keyword', 'rag'], description: '检索方式，默认 keyword' },
            },
            required: ['query'],
            additionalProperties: false,
        },
        output: {
            schema: {
                type: 'object',
                properties: {
                    mode: text('实际使用的检索方式'),
                    count: { type: 'integer' },
                    items: {
                        type: 'array',
                        items: {
                            type: 'object',
                            properties: {
                                id: text('图集里的文件名（不含扩展名），直接传给 send_image'),
                                score: { type: 'number' },
                            },
                            required: ['id'],
                            additionalProperties: false,
                        },
                    },
                },
                required: ['mode', 'count', 'items'],
                additionalProperties: false,
            },
            render(args, value) {
                if (value.count === 0) return '库里没有图（这是空库，或词太偏）'
                return value.items.map((item, index) => `${index + 1}. ${item.id}`).join(' / ')
            },
        },
        async execute(args) {
            const limit = Math.max(1, Math.min(12, Number(args.limit ?? 5)))
            const query = String(args.query ?? '')
            if (args.mode === 'rag' && typeof self.embed === 'function') {
                try {
                    const { vector } = await self.embed('text', query)
                    const hits = stickers.ragScores(vector)
                    if (hits.length > 0) {
                        const items = hits.slice(0, limit).map(hit => ({ id: hit.id, score: Number(hit.score ?? 0) }))
                        log('sticker: rag search', JSON.stringify({ query, hits: items.length, top: items[0]?.score, vectors: stickers.vectorCount() }))
                        return { mode: 'rag', count: items.length, items }
                    }
                    log('sticker: rag 无向量可用，退回文本向量', JSON.stringify({ query }))
                }
                catch (error) {
                    log('sticker: rag 失败，退回文本向量', describe(error))
                }
            }
            if (args.mode === 'rag') {
                const hits = stickers.textVectorSearch(query, limit)
                if (hits.length > 0) {
                    const items = hits.map(hit => ({ id: hit.id, score: Number(hit.score ?? 0) }))
                    log('sticker: rag search', JSON.stringify({ query, hits: items.length, top: items[0]?.score }))
                    return { mode: 'rag', count: items.length, items }
                }
            }                const items = stickers.search(query, limit).map(entry => ({ id: entry.id, score: Number(entry.score ?? 0) }))
            log('sticker: search', JSON.stringify({ query, hits: items.length }))
            return { mode: 'keyword', count: items.length, items }
        },
    }))

    if (!guest) {
    agentCtx.tools.register(asTool({
        name: 'sticker_add',
        description: '把一张图加进收藏区（用户明确让你收藏/保存时才用）。必须给 caption：它会直接变成文件名（也就是这张图的标），以后用户点名时靠这个名字被检索到。没名字的图不允许入库。',
        parameters: {
            type: 'object',
            properties: {
                path: text('图片在本机的绝对路径，例如 /path/to/image.jpg'),
                caption: text('必填。这张图的标/一句话描述，会直接当文件名，例如「翻白眼无语」「开心蹦跳比耶」'),
            },
            required: ['path', 'caption'],
            additionalProperties: false,
        },
        output: {
            schema: {
                type: 'object',
                properties: {
                    ok: { type: 'boolean' },
                    id: text('入库后的文件名（不含扩展名）'),
                    note: text('说明'),
                    total: { type: 'integer', description: '图集现在有几张' },
                },
                required: ['ok'],
                additionalProperties: false,
            },
            render(args, value) {
                if (value.ok !== true) return `没入库：${value.note ?? ''}`
                return `已入库「${value.id}」，图集现在 ${value.total} 张`
            },
        },
        async execute(args) {
            const caption = String(args.caption ?? '').trim()
            if (caption === '') return { ok: false, note: 'caption 必填：名字就是这张图的标' }
            const file = String(args.path ?? '').trim()
            let buffer
            try {
                buffer = fs.readFileSync(file)
            }
            catch {
                return { ok: false, note: `读不到文件：${file}` }
            }
            if (buffer.length === 0) return { ok: false, note: '文件是空的' }
            if (buffer.length > 8 * 1024 * 1024) return { ok: false, note: '文件超过 8MB' }
            const entry = stickers.add(buffer, { ext: path.extname(file).slice(1) || 'png', caption, from: 'tool' })
            return { ok: true, id: entry.id, note: `${entry.id}.${entry.ext}`, total: total() }
        },
    }))

    agentCtx.tools.register(asTool({
        name: 'sticker_remove',
        description: '从图集里彻底删掉一张图（用户点名要删，或随机抽到/发出的图被确认不合适、以后都不想再见到时用）。给文件名/id（sticker_search 返回的标，或 sticker_random 返回的 file 文件名）。收藏区的图会连同检索向量一起删；inbox 原图库里的图直接删文件。sticker_random 抽到非表情后就用它删掉再重抽。',
        parameters: {
            type: 'object',
            properties: {
                id: text('要删掉的图的文件名/id（sticker_search 的标，或 sticker_random 返回的 file）'),
            },
            required: ['id'],
            additionalProperties: false,
        },
        output: {
            schema: {
                type: 'object',
                properties: {
                    ok: { type: 'boolean' },
                    id: text('删掉的文件名'),
                    note: text('说明'),
                    total: { type: 'integer', description: '图集现在有几张' },
                },
                required: ['ok'],
                additionalProperties: false,
            },
            render(args, value) {
                if (value.ok !== true) return `没删掉：${value.note ?? ''}`
                return `已从${value.note ?? ''}删掉「${value.id}」，图集现在 ${value.total} 张`
            },
        },
        async execute(args) {
            const id = String(args.id ?? '').trim()
            if (id === '') return { ok: false, note: '要删的图标不能为空' }
            if (typeof stickers.remove !== 'function') return { ok: false, id, note: '这个渠道不支持删图' }
            try {
                const entry = stickers.remove(id)
                if (entry === null) return { ok: false, id, note: `图集里没有这张图（收藏区共 ${total()} 张）` }
                return { ok: true, id: entry.id, note: entry.where, total: total() }
            }
            catch (error) {
                return { ok: false, id, note: describe(error) }
            }
        },
    }))
    }

    agentCtx.tools.register(asTool({
        name: 'send_image',
        description: guest
            ? '从收藏区发一张图片到当前 QQ 聊天：用 id 指定文件名，或用 query 搜一张；可带 text 配文。QQ 不解析回复里的 Markdown 图片，要发图必须调用这个工具。发完如果返回 message_id，多模态模型会看到图，可确认是否合适；不合适用返回的 message_id 调 recall_msg 撤回。'
            : '把一张图片发到当前 QQ 聊天。支持本机图片路径（path）、http(s) 图片直链（url），或从收藏区按 id/query 挑一张；可带 text 配文。QQ 不解析回复里的 Markdown 图片，要发图必须调用这个工具。发完如果返回 message_id，多模态模型会看到图，可确认是否合适；不合适用返回的 message_id 调 recall_msg 撤回。',
        parameters: {
            type: 'object',
            properties: {
                ...(guest ? {} : {
                    path: text('本机图片文件的完整路径（sticker_random 返回的 path 就填这里）。给了 path 就忽略 url/id/query'),
                    url: text('http(s) 图片直链；和 path 二选一，给了 url 就忽略 id/query'),
                }),
                id: text('收藏区里的文件名，例如「翻白眼无语」'),
                query: text('没给 id 时，用这句话去收藏区搜一张'),
                text: text('要一起发出去的文字（可选）'),
            },
            additionalProperties: false,
        },
        output: {
            schema: {
                type: 'object',
                properties: {
                    ok: { type: 'boolean' },
                    id: text('实际发出去的图'),
                    message_id: { type: 'integer', description: '发出去的消息 ID，用来撤回' },
                    note: text('说明'),
                },
                required: ['ok'],
                additionalProperties: false,
            },
            render(args, value) {
                return value.ok === true ? `已发图「${value.id}」（message_id=${value.message_id ?? 0}，不合适可撤回）` : `没发出去：${value.note ?? ''}`
            },
        },
        async execute(args, exec) {
            const extra = typeof args.text === 'string' && args.text.trim() !== '' ? args.text.trim() : ''
            // 优先用 path：sticker_random 抽出来给模型看过、确认合适的图，直接发这个文件。
            // 访客只允许从收藏区按 id/query 发图：即使调用方硬塞 path/url 也一律忽略。
            const directPath = !guest && typeof args.path === 'string' && args.path.trim() !== '' ? args.path.trim() : ''
            const rawUrl = !guest && typeof args.url === 'string' ? args.url.trim() : ''
            let file = null
            let label = ''
            if (directPath !== '') {
                if (!fs.existsSync(directPath)) return { ok: false, note: `找不到文件：${directPath}` }
                file = directPath
                label = path.basename(directPath)
            }
            else if (rawUrl !== '') {
                if (!/^https?:\/\//i.test(rawUrl)) return { ok: false, note: 'url 只支持 http(s) 图片直链' }
                file = rawUrl
                try { label = decodeURIComponent(path.basename(new URL(rawUrl).pathname)) || rawUrl }
                catch { label = rawUrl }
            }
            if (file === null) {
                let entry = null
                if (typeof args.id === 'string' && args.id.trim() !== '') {
                    entry = stickers.byId(args.id.trim())
                    if (entry === null) {
                        const hits = stickers.search(args.id.trim(), 1)
                        entry = hits[0] ?? null
                    }
                }
                else if (typeof args.query === 'string' && args.query.trim() !== '') {
                    entry = stickers.search(args.query.trim(), 1)[0] ?? null
                }
                if (entry === null) return { ok: false, note: `库里找不到这张图（图集共 ${total()} 张）` }
                file = entry.file
                label = entry.id
            }
            const sendImage = self.outbound('sendImage')
            if (sendImage === null) return { ok: false, id: label, note: '这个渠道发不了图' }
            let messageId = 0
            try {
                // sendImage(ref, file, text)：有配文时它自己先发字再发图。
                messageId = Number(await sendImage(ref, file, extra)) || 0
            }
            catch (error) {
                return { ok: false, id: label, note: describe(error) }
            }
            if (messageId === 0) return { ok: false, id: label, note: '没拿到消息 ID，图没发出去' }
            const value = { ok: true, id: label, message_id: messageId }
            // 多模态模型：把刚发的图作为图像附件塞回工具结果，当场就能看到画面。
            // 本轮 sticker_random 已经给模型看过同一张图就不再重复贴——同一张图别进上下文两遍。
            const isRemote = /^https?:\/\//i.test(file)
            const attachment = !isRemote ? await self.admitImage(self.ctx, exec, ref, file) : null
            if (attachment !== null) {
                rememberProjection(exec, value, [{ type: 'text', text: `已发图「${label}」（message_id=${messageId}，不合适可撤回）` }], [
                    { type: 'text', text: `已发图「${label}」（message_id=${messageId}，不合适可用 recall_msg 撤回后道歉）` },
                    { type: 'image', attachment },
                ])
            }
            return value
        },
        projectContent,
    }))

    // 随机抽图：只把图交给模型过目，不直接发到 QQ。模型确认合适再 send_image(path=...)。
    if (!guest) agentCtx.tools.register(asTool({
        name: 'sticker_random',
        description: '从原图库（inbox）里随机抽一张图，先只给你自己看，不直接发到 QQ。抽的是所有图片，可能是截图、拍照、宣传图等非表情。如果你是多模态模型，结果里会带上这张图：看一眼——是合适的表情就用 send_image 并把 path 填成返回的路径发出去；是截图/照片/宣传图等非表情就用 sticker_remove 删掉它再重新抽。非多模态模型看不到画面，请慎用本工具，改用 sticker_search。',
        parameters: {
            type: 'object',
            properties: {},
            additionalProperties: false,
        },
        output: {
            schema: {
                type: 'object',
                properties: {
                    ok: { type: 'boolean' },
                    file: text('抽到的文件名'),
                    path: text('抽到图片的本机完整路径，确认合适后填给 send_image 的 path'),
                    note: text('说明'),
                },
                required: ['ok'],
                additionalProperties: false,
            },
            render(args, value) {
                return value.ok === true ? `抽到一张图「${value.file}」：${value.path}\n${RANDOM_NOTE}` : `抽图失败：${value.note ?? ''}`
            },
        },
        async execute(args, exec) {
            const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'])
            let files = []
            try {
                files = fs.readdirSync(stickers.inbox)
                    .filter(name => IMAGE_EXTS.has(path.extname(name).slice(1).toLowerCase()))
                    .sort()
            }
            catch (error) {
                return { ok: false, note: `读不到图库：${describe(error)}` }
            }
            if (files.length === 0) return { ok: false, note: '图库（inbox）里没有图' }
            const picked = files[Math.floor(Math.random() * files.length)]
            const file = path.join(stickers.inbox, picked)
            log('sticker: random 抽图（未发送）', picked)
            // JSON 只留机器字段（ok/file/path）；说明只说一遍——由 render/投影那份带图 content 说。
            const value = {
                ok: true,
                file: picked,
                path: file,
            }
            const attachment = await self.admitImage(self.ctx, exec, ref, file)
            if (attachment !== null) {
                // fallbackContent 必须和 render() 产出逐字一致，投影门才放行。
                const fallbackText = `抽到一张图「${picked}」：${file}\n${RANDOM_NOTE}`
                rememberProjection(exec, value, [{ type: 'text', text: fallbackText }], [
                    { type: 'text', text: fallbackText },
                    { type: 'image', attachment },
                ])
            }
            return value
        },
        projectContent,
    }))
}
