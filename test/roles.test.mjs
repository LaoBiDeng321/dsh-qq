import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
    ROLE_ADMIN,
    ROLE_GUEST,
    PRESET_ADMIN,
    PRESET_GUEST,
    PERMISSION_ADMIN,
    PERMISSION_GUEST,
    role_of,
    private_allowed,
    is_admin_id,
    preset_for,
    permission_for,
} from '../lib/chat/roles.mjs'
import { ChatBridge, OUTBOUND_KEY } from '../lib/chat/chat.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')

function knobs(extra = {}) {
    return {
        persona: 'fish',
        workspaceRoot: path.join(root, 'test', '.unused-workspace'),
        access: { owners: ['10001'], guests: ['20002'], groups: ['900001'], triggerNames: ['BOT'] },
        ...extra,
    }
}

test('角色判定：管理员私聊是 admin，访客私聊与所有群一律 guest', () => {
    const config = knobs()
    assert.equal(role_of(config, { type: 'private', id: '10001' }), ROLE_ADMIN)
    assert.equal(role_of(config, { type: 'private', id: '20002' }), ROLE_GUEST)
    assert.equal(role_of(config, { type: 'private', id: '30003' }), ROLE_GUEST)
    // 管理员被拉进群也只是群里的访客。
    assert.equal(role_of(config, { type: 'group', id: '900001' }), ROLE_GUEST)
    assert.equal(role_of(config, { type: 'group', id: '10001' }), ROLE_GUEST)
    assert.equal(role_of({}, { type: 'private', id: '10001' }), ROLE_GUEST)
})

test('私聊放行名单包含管理员与访客；管理员判断只看 owners', () => {
    const config = knobs()
    assert.equal(private_allowed(config, '10001'), true)
    assert.equal(private_allowed(config, '20002'), true)
    assert.equal(private_allowed(config, '30003'), false)
    assert.equal(private_allowed(config, ''), false)
    assert.equal(private_allowed({}, '10001'), false)
    assert.equal(is_admin_id(config, '10001'), true)
    assert.equal(is_admin_id(config, '20002'), false)
    assert.equal(preset_for(ROLE_ADMIN), PRESET_ADMIN)
    assert.equal(preset_for(ROLE_GUEST), PRESET_GUEST)
    assert.equal(permission_for(ROLE_ADMIN), PERMISSION_ADMIN)
    assert.equal(permission_for(ROLE_GUEST), PERMISSION_GUEST)
})

test('会话 id 按角色隔离：管理员私聊沿用旧 id，访客私聊与群聊走 guest 命名空间', () => {
    const bridge = new ChatBridge({ on() {} }, () => knobs(), {})
    const admin = { type: 'private', id: '10001', name: '主人' }
    const guest = { type: 'private', id: '20002', name: '访客' }
    const group = { type: 'group', id: '900001', name: '测试群' }
    assert.equal(bridge.role(admin), ROLE_ADMIN)
    assert.equal(bridge.sessionId(admin), 'qq-fish-private-10001')
    assert.equal(bridge.sessionId(guest), 'qq-fish-guest-private-20002')
    assert.equal(bridge.sessionId(group), 'qq-fish-guest-group-900001')
    assert.equal(bridge.key(admin), 'admin:private:10001')
    assert.equal(bridge.key(guest), 'guest:private:20002')
    assert.equal(bridge.key(group), 'guest:group:900001')
})

test('同一 QQ 从管理员降为访客后，角色、会话 id、队列 key 都会切换', () => {
    let config = knobs()
    const bridge = new ChatBridge({ on() {} }, () => config, {})
    const ref = { type: 'private', id: '10001' }
    assert.equal(bridge.role(ref), ROLE_ADMIN)
    assert.equal(bridge.sessionId(ref), 'qq-fish-private-10001')
    config = knobs({ access: { owners: ['10001'], guests: [], groups: [] } })
    assert.equal(bridge.role(ref), ROLE_ADMIN)
    config = knobs({ access: { owners: ['99999'], guests: ['10001'], groups: [] } })
    assert.equal(bridge.role(ref), ROLE_GUEST)
    assert.equal(bridge.sessionId(ref), 'qq-fish-guest-private-10001')
    assert.notEqual(bridge.key({ type: 'private', id: '10001' }), 'admin:private:10001')
})

function fakeAgentCtx() {
    const tools = new Map()
    const sections = []
    let guard = null
    return {
        tools: {
            register: tool => tools.set(tool.name, tool),
            guard: fn => { guard = fn },
        },
        systemPrompt: { section: section => sections.push(section) },
        dump: () => ({ tools: [...tools.keys()].sort(), sections: sections.map(section => section.name), guard }),
        tools_map: tools,
    }
}

function bridgeWith(ctx, config = knobs()) {
    const mountCalls = []
    const permissions = []
    const approvals = []
    const fakeCtx = {
        on() {},
        agents: {},
        workspaceRegistry: {},
        agentPresets: {
            mount: async (agentCtx, preset) => {
                mountCalls.push(preset)
                if (preset === 'qq-chat') return { id: 'qq-chat', name: 'QQ Chat（管理员）' }
                if (preset === 'qq-chat-guest') return { id: 'qq-chat-guest', name: 'QQ Chat（访客）' }
                return null
            },
        },
        permissionPresets: { set: (session, name) => permissions.push({ session, name }) },
        approval: { setPolicy: (agent, policy) => approvals.push({ agent, policy }) },
    }
    const bridge = new ChatBridge(fakeCtx, () => config, {
        stickers: { count: () => 0, byId: () => null, search: () => [] },
        sendImage: async () => 0,
    })
    return { bridge, mountCalls, permissions, approvals }
}

test('管理员私聊挂 qq-chat 预设，装上完整本机工具，权限 danger-full-access + approval never', async () => {
    const { bridge, mountCalls, permissions, approvals } = bridgeWith()
    const agentCtx = fakeAgentCtx()
    const ref = { type: 'private', id: '10001', name: '主人' }
    await bridge.composeAgent(agentCtx, ref, { mountPreset: true })
    assert.deepEqual(mountCalls, ['qq-chat'])
    const names = agentCtx.dump().tools
    for (const required of ['send_file', 'schedule_wake', 'qq_handover', 'sticker_random', 'sticker_add', 'sticker_remove', 'sticker_search', 'send_image', 'recall_msg', 'poke'])
        assert.ok(names.includes(required), `管理员应装上 ${required}`)
    const sendImage = agentCtx.tools_map.get('send_image')
    assert.ok('path' in sendImage.parameters.properties)
    assert.ok('url' in sendImage.parameters.properties)
    assert.equal(typeof agentCtx.dump().guard, 'function')
    const session = { id: 'qq-fish-private-10001' }
    const agent = { session }
    bridge.apply_permission(agent, ref)
    assert.deepEqual(permissions, [{ session, name: 'danger-full-access' }])
    assert.deepEqual(approvals, [{ agent, policy: 'never' }])
})

test('访客私聊与群聊挂 qq-chat-guest 预设，不装任何本机文件、shell、定时、交接或表情库增删/随机抽图工具', async () => {
    for (const ref of [{ type: 'private', id: '20002', name: '访客' }, { type: 'group', id: '900001', name: '测试群' }]) {
        const config = knobs()
        const { bridge, mountCalls, permissions, approvals } = bridgeWith({}, config)
        const agentCtx = fakeAgentCtx()
        await bridge.composeAgent(agentCtx, ref, { mountPreset: true })
        assert.deepEqual(mountCalls, ['qq-chat-guest'])
        const names = agentCtx.dump().tools
        for (const forbidden of ['send_file', 'schedule_wake', 'qq_handover', 'sticker_random', 'sticker_add', 'sticker_remove'])
            assert.equal(names.includes(forbidden), false, `访客不应装上 ${forbidden}`)
        for (const allowed of ['sticker_search', 'send_image', 'recall_msg', 'poke'])
            assert.ok(names.includes(allowed), `访客应保留 ${allowed}`)
        const sendImage = agentCtx.tools_map.get('send_image')
        assert.equal('path' in sendImage.parameters.properties, false)
        assert.equal('url' in sendImage.parameters.properties, false)
        assert.match(sendImage.description, /id/)
        assert.equal(agentCtx.dump().sections.includes('qq:persona'), true)
        const agent = { session: { id: 'guest-session' } }
        bridge.apply_permission(agent, ref)
        assert.deepEqual(permissions, [{ session: agent.session, name: 'read-only' }])
        // read-only 预设的 approval 是 ask，QQ 没有审批界面，apply_permission 必须把它拨回 never。
        assert.deepEqual(approvals, [{ agent, policy: 'never' }])
    }
})

test('访客 send_image 硬塞 path/url 也会被忽略，只从收藏区取图', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-qq-roles-'))
    try {
        const secret = path.join(dir, 'secret.png')
        fs.writeFileSync(secret, 'x')
        const sent = []
        const config = knobs()
        const ctx = {
            on() {},
            agentPresets: { mount: async () => ({ id: 'qq-chat-guest' }) },
        }
        const bridge = new ChatBridge(ctx, () => config, {
            stickers: {
                count: () => 1,
                byId: id => id === '翻白眼无语' ? { id: '翻白眼无语', file: path.join(dir, 'sticker.png') } : null,
                search: () => [],
            },
            sendImage: async (ref, file, text) => { sent.push({ ref, file, text }); return 42 },
        })
        globalThis[OUTBOUND_KEY] = undefined
        const agentCtx = fakeAgentCtx()
        const ref = { type: 'private', id: '20002' }
        await bridge.composeAgent(agentCtx, ref, { mountPreset: true })
        const sendImage = agentCtx.tools_map.get('send_image')
        const blocked = await sendImage.execute({ path: secret, text: '偷文件' }, {})
        assert.equal(blocked.ok, false)
        assert.equal(sent.length, 0)
        const ok = await sendImage.execute({ id: '翻白眼无语', text: '你好' }, {})
        assert.equal(ok.ok, true)
        assert.equal(sent.length, 1)
        assert.equal(sent[0].file, path.join(dir, 'sticker.png'))
    }
    finally {
        delete globalThis[OUTBOUND_KEY]
        try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ }
    }
})

test('访客预设挂载失败时直接报错，不退回到宿主默认预设', async () => {
    const ctx = {
        on() {},
        agentPresets: { mount: async () => null },
        approval: { setPolicy() {} },
    }
    const bridge = new ChatBridge(ctx, () => knobs(), { stickers: { count: () => 0, byId: () => null, search: () => [] } })
    const agentCtx = fakeAgentCtx()
    await assert.rejects(() => bridge.composeAgent(agentCtx, { type: 'private', id: '20002' }, { mountPreset: true }), /访客预设 qq-chat-guest 没有挂载成功/)
    assert.equal(agentCtx.dump().tools.length, 0)
})

test('dsh-qq 的 cordis.patch.yml 注册了管理员与访客两个预设，且访客组合不含本机工具', () => {
    const source = fs.readFileSync(path.join(root, 'cordis.patch.yml'), 'utf8')
    assert.match(source, /id: qq-chat\b/)
    assert.match(source, /id: qq-chat-guest\b/)
    assert.match(source, /name: '@deepseek-ai\/dsh-agent-preset'/)
    // 管理员组合含文件、PowerShell、子代理、文档交付。
    for (const plugin of ['@deepseek-ai/dsh-tool-fs', '@deepseek-ai/dsh-tool-fs-search', '@deepseek-ai/dsh-tool-pwsh', '@deepseek-ai/dsh-tool-subagent', '@deepseek-ai/dsh-tool-present'])
        assert.ok(source.includes(plugin), `管理员预设应包含 ${plugin}`)
    // 取访客预设段落：从 qq-chat-guest 到文件结尾，只允许联网与压缩相关插件。
    const guest = source.slice(source.indexOf('id: preset-qq-chat-guest'))
    assert.ok(guest.includes('@deepseek-ai/dsh-tool-web'))
    assert.ok(guest.includes('@deepseek-ai/dsh-compaction-basic'))
    for (const plugin of ['tool-fs', 'tool-fs-search', 'tool-bash', 'tool-pwsh', 'tool-subagent', 'tool-workflow', 'tool-ralph', 'tool-present', 'agent-instructions', 'tool-skill', 'tool-jobs', 'skill-filesystem', 'tool-todo', 'command-goal', 'tool-goal', 'tool-bash'])
        assert.equal(guest.includes(plugin), false, `访客预设不应包含 ${plugin}`)
})
