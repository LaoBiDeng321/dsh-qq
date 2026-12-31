import path from 'node:path'
import { describe, log } from '../log.mjs'
import { asTool } from './chat_helpers.mjs'
import { enabledSkills, personaRoot, renderPersonaText } from './persona.mjs'
import { renderSkills } from './skills.mjs'
import { role_of, ROLE_ADMIN } from './roles.mjs'

export function installSendFileTool(self, agentCtx, ref) {
    const text = description => ({ type: 'string', description })

    agentCtx.tools.register(asTool({
        name: 'send_file',
        description: '把本机上的一个文件发给当前 QQ 聊天。私聊直接发文件给对方，群聊传到群文件。发文字请直接回复，发图片用 send_image；这个只管普通文件。',
        parameters: {
            type: 'object',
            properties: {
                path: text('文件的绝对路径，例如 /path/to/notes.md'),
                name: text('对方看到的文件名，可选，默认用原文件名'),
            },
            required: ['path'],
            additionalProperties: false,
        },
        output: {
            schema: {
                type: 'object',
                properties: {
                    ok: { type: 'boolean' },
                    file: text('实际发出去的文件路径'),
                    note: text('说明'),
                },
                required: ['ok'],
                additionalProperties: false,
            },
            render(args, value) {
                return value.ok === true ? `已发文件 ${value.file}` : `没发出去：${value.note ?? ''}`
            },
        },
        timeoutMs: 180000,
        async execute(args) {
            const file = String(args.path ?? '').trim()
            if (file === '') return { ok: false, note: '没给路径' }
            const sendFile = self.outbound('sendFile')
            if (sendFile === null) return { ok: false, file, note: '这个渠道发不了文件' }
            try {
                const name = typeof args.name === 'string' && args.name.trim() !== ''
                    ? args.name.trim()
                    : path.basename(file)
                await sendFile(ref, file, name)
            }
            catch (error) {
                return { ok: false, file, note: describe(error) }
            }
            return { ok: true, file }
        },
    }))
}

export function installRecallTool(self, agentCtx, ref) {
    agentCtx.tools.register(asTool({
        name: 'recall_msg',
        description: '撤回本机器人刚发的一条消息。传 message_id（send_image / sticker_random / send_text 的结果里会给）。发现发错图或说错话时用它撤掉，然后重新发言道歉。',
        parameters: {
            type: 'object',
            properties: {
                message_id: { type: 'integer', description: '要撤回的消息 ID，来自发消息工具的结果' },
            },
            required: ['message_id'],
            additionalProperties: false,
        },
        output: {
            schema: {
                type: 'object',
                properties: {
                    ok: { type: 'boolean' },
                    message_id: { type: 'integer' },
                    note: { type: 'string', description: '说明' },
                },
                required: ['ok'],
                additionalProperties: false,
            },
            render(args, value) {
                return value.ok === true ? `已撤回消息 ${value.message_id}` : `撤回失败：${value.note ?? ''}`
            },
        },
        async execute(args) {
            const id = Number(args.message_id)
            if (!Number.isSafeInteger(id) || id === 0) return { ok: false, note: 'message_id 无效' }
            const recall = self.outbound('recall')
            if (recall === null) return { ok: false, message_id: id, note: '这个渠道不支持撤回' }
            try {
                await recall(ref, id)
                log('recall: 撤回', ref.type, ref.id, id)
                return { ok: true, message_id: id }
            }
            catch (error) {
                return { ok: false, message_id: id, note: describe(error) }
            }
        },
    }))
}

export function installPokeTool(self, agentCtx, ref) {
    agentCtx.tools.register(asTool({
        name: 'poke',
        description: '戳一戳（拍一拍）当前 QQ 聊天里的某个人，对方会收到窗口抖动。群聊传 user_id 戳指定成员；不传就戳最近在群里发言的人。私聊不用传参数，戳对方。适合玩闹互动或想引起对方注意时用，注意分寸，别连续刷。',
        parameters: {
            type: 'object',
            properties: {
                user_id: { type: 'string', description: '要戳的 QQ 号；群聊可选（默认最近发言的人），私聊忽略本参数' },
            },
            additionalProperties: false,
        },
        output: {
            schema: {
                type: 'object',
                properties: {
                    ok: { type: 'boolean' },
                    user_id: { type: 'string', description: '实际戳的 QQ 号' },
                    note: { type: 'string', description: '失败原因' },
                },
                required: ['ok'],
                additionalProperties: false,
            },
            render(args, value) {
                return value.ok === true ? `已戳一戳 ${value.user_id}` : `戳一戳失败：${value.note ?? ''}`
            },
        },
        async execute(args) {
            const raw = String(args?.user_id ?? '').trim()
            let userId = raw
            if (ref.type !== 'group') {
                userId = String(ref.id)
            }
            else if (raw === '') {
                const lastSender = self.outbound('lastSender')
                userId = typeof lastSender === 'function' ? String(lastSender(ref.id) ?? '') : ''
                if (userId === '') return { ok: false, note: '这个群还没有发言记录，先传 user_id' }
            }
            if (!/^\d{5,11}$/.test(userId)) return { ok: false, user_id: userId, note: 'user_id 无效' }
            const poke = self.outbound('poke')
            if (poke === null) return { ok: false, user_id: userId, note: '这个渠道不支持戳一戳' }
            try {
                await poke(ref, userId)
                log('poke: 戳一戳', ref.type, ref.id, userId)
                return { ok: true, user_id: userId }
            }
            catch (error) {
                return { ok: false, user_id: userId, note: describe(error) }
            }
        },
    }))
}

export function installScheduleTool(self, agentCtx, ref) {
    const text = description => ({ type: 'string', description })
    const integer = description => ({ type: 'integer', description })

    agentCtx.tools.register(asTool({
        name: 'schedule_wake',
        description: '设置一次性定时唤醒。调用本工具只在后台登记后就立即返回，不会等待倒计时，你也不要耗着等它。到点时系统会给你发一条消息，开头是「这条定时消息唤醒了你。」；如果你填了 text 备注，备注会原样附在消息里。你的回复会自动发回当前 QQ 聊天。两种时间方式二选一：(1) after_seconds：多少秒之后唤醒，间隔由你自己换算成总秒数；(2) year、month、day、hour、minute、second（秒可选，默认 0）：按本机时区的具体时间唤醒。',
        parameters: {
            type: 'object',
            properties: {
                after_seconds: { type: 'number', description: '多少秒之后唤醒，必须大于 0；自己把想要的时间间隔换算成总秒数。与具体时间字段二选一' },
                year: integer('具体时间的年份（本机时区，例如 2026）'),
                month: integer('具体时间的月份 1-12'),
                day: integer('具体时间的日期 1-31'),
                hour: integer('具体时间的小时 0-23（24 小时制）'),
                minute: integer('具体时间的分钟 0-59'),
                second: integer('具体时间的秒 0-59；可选，不填默认 0'),
                text: text('可选备注。到点唤醒时原样附在「这条定时消息唤醒了你。」后面'),
            },
            additionalProperties: false,
        },
        output: {
            schema: {
                type: 'object',
                properties: {
                    ok: { type: 'boolean' },
                    id: text('定时任务 id'),
                    scheduled_at: text('实际唤醒时间，本机时区 YYYY-MM-DD HH:mm:ss'),
                    timezone: text('本机时区名'),
                    delay_seconds: { type: 'number', description: '距离唤醒还有多少秒' },
                    note: text('失败原因'),
                },
                required: ['ok'],
                additionalProperties: false,
            },
            render(args, value) {
                if (value.ok !== true) return `定时唤醒设置失败：${value.note ?? '未知原因'}`
                const remark = typeof args.text === 'string' && args.text.trim() !== ''
                    ? `；备注：${args.text.trim()}`
                    : ''
                return `已设置定时唤醒：${value.scheduled_at}（${value.timezone}，约 ${value.delay_seconds} 秒后）${remark}。已交给后台计时，到点会唤醒你，不用在这里等。`
            },
        },
        async execute(args) {
            const scheduler = self.outbound('scheduler') ?? self.scheduler
            if (scheduler === null || scheduler === undefined) return { ok: false, note: '定时唤醒服务没有启用' }
            const result = scheduler.schedule(args, ref)
            if (!result.ok) return { ok: false, note: result.note }
            log('wake: 工具登记', result.task.id, ref.type, ref.id, result.scheduledAtLocal)
            return {
                ok: true,
                id: result.task.id,
                scheduled_at: result.scheduledAtLocal,
                timezone: result.timezone,
                delay_seconds: result.delaySeconds,
            }
        },
    }))
}

export function installPersonaSection(self, agentCtx, ref) {
    const prompt = agentCtx.systemPrompt
    if (prompt?.section === undefined) {
        log('prompt: 宿主没有 systemPrompt 服务，人设只能走 AGENTS.md')
        return
    }
    prompt.section({
        name: 'qq:persona',
        order: 24,
        interpolate: false,
        text: () => {
            const knobs = self.getKnobs(ref)
            const persona = renderPersonaText(knobs)
            const skills = renderSkills(personaRoot(knobs), enabledSkills(knobs))
            if (persona === '') return ''
            const identity = role_of(knobs, ref) === ROLE_ADMIN
                ? '当前身份：管理员。'
                : '当前身份：访客。你只能聊天、发收藏表情、撤回消息、戳一戳，以及联网搜索；不能读写本机文件、执行命令或操作本机电脑。'
            const head = `[QQ 人设：${knobs.persona ?? 'default'}]\n这里的每句话都会作为 QQ 消息发出去；用户消息来自 QQ（群聊/私聊），不是本地终端。\n${identity}`
            return [head, persona, skills].filter(part => part !== '').join('\n\n')
        },
    })
    log('prompt: 已挂人设段', self.getKnobs(ref)?.persona ?? 'default')
}

export function installHandoverTool(self, agentCtx, ref) {
    agentCtx.tools.register(asTool({
        name: 'qq_handover',
        description: '自动交接专用：在插件触发交接整理时，把给下一个会话窗口的交接正文提交给插件，由插件在新的会话窗口里作为初始提示词发过去。普通聊天不要调用；只有收到「自动交接 · 内部提醒」的整理回合才需要调用，并先更新好工作区的 notes.md。',
        parameters: {
            type: 'object',
            properties: {
                content: { type: 'string', description: '交接正文：目标、关键背景、已完成、未完成、注意事项、下一步，确保没有旧上下文的新窗口也能直接接手。' },
            },
            required: ['content'],
            additionalProperties: false,
        },
        output: {
            schema: {
                type: 'object',
                properties: {
                    ok: { type: 'boolean' },
                    note: { type: 'string' },
                },
                required: ['ok'],
                additionalProperties: false,
            },
            render(args, value) {
                return value.ok === true ? (value.note ?? '交接已提交') : `没有接收交接：${value.note ?? ''}`
            },
        },
        timeoutMs: 30000,
        async execute(args) {
            const handover = self.handover ?? null
            if (handover === null || typeof handover.submitHandover !== 'function') {
                return { ok: false, note: '自动交接服务没有启用；请把交接正文写入工作区的 handover.md。' }
            }
            try {
                return handover.submitHandover(ref, args.content)
            }
            catch (error) {
                return { ok: false, note: describe(error) }
            }
        },
    }))
}
