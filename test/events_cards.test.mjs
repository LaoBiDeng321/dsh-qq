import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { MessageBuffer } from '../lib/chat/buffer.mjs'
import {
    PendingEvents,
    decideEvent,
    describeEvent,
    eventKey,
    eventRoom,
    eventsWanted,
    isSelfPoke,
} from '../lib/wake/events.mjs'
import { renderCardSegment, renderJsonCard, renderXmlCard } from '../lib/qq/cards.mjs'
import { groupWakeDecision, matchedTrigger, renderMessage, segmentText } from '../index.js'

const knobs = {
    access: {
        owners: ['10001'],
        groups: ['20001'],
    },
    wake: {
        on: ['notify/poke', 'request/friend'],
        log: ['notify/title', 'bot_offline'],
        cooldownMs: 30000,
        logDedupeMs: 30000,
    },
}

const groupPoke = {
    post_type: 'notice',
    notice_type: 'notify',
    sub_type: 'poke',
    group_id: 20001,
    user_id: 10001,
    target_id: 10002,
    action: '戳了戳',
    suffix: '脑袋',
    time: 1798548762,
}

const privatePoke = {
    post_type: 'notice',
    notice_type: 'notify',
    sub_type: 'poke',
    user_id: 10001,
    sender_id: 10001,
    target_id: 10002,
    action: '戳了戳',
    time: 1798548762,
}

test('戳一戳事件键、描述与消息格式一致', () => {
    assert.equal(eventKey(groupPoke), 'notify/poke')
    assert.match(describeEvent(groupPoke), /10001 戳了戳 10002（戳了戳 脑袋）/)
    assert.match(describeEvent(privatePoke), /10001 戳了戳 10002/)
})

test('戳一戳描述带名字解析时显示名字(ID)，查不到保留裸号', () => {
    const nameOf = id => ({ 10001: '二尾灵猫', 10002: '肥鱼' })[String(id)] ?? ''
    assert.match(describeEvent(groupPoke, nameOf), /二尾灵猫\(10001\) 戳了戳 肥鱼\(10002\)（戳了戳 脑袋）/)
    // 只有 sender 有名字：target 保留裸号
    assert.match(describeEvent(groupPoke, id => (String(id) === '10001' ? '二尾灵猫' : '')), /二尾灵猫\(10001\) 戳了戳 10002/)
    // 不传 nameOf 时保持原样（裸号）
    assert.match(describeEvent(groupPoke), /10001 戳了戳 10002（戳了戳 脑袋）/)
})

test('表情回应的 emoji_id 转成表情文字名，认不出退回 [表情N]', () => {
    const reaction = id => ({
        post_type: 'notice', notice_type: 'group_msg_emoji_like',
        group_id: 20001, user_id: 3826367192, likes: [{ emoji_id: id, count: 1 }],
        time: 1798548762,
    })
    assert.match(describeEvent(reaction('66')), /贴了表情回应 \[爱心\] ×1/)
    assert.match(describeEvent(reaction(76)), /贴了表情回应 \[赞\] ×1/)
    assert.match(describeEvent(reaction(9999)), /贴了表情回应 \[表情9999\] ×1/)
})

test('自己发起的戳一戳不回环触发，别人戳的不会被过滤', () => {
    assert.equal(isSelfPoke(groupPoke, 10002), false)
    assert.equal(isSelfPoke({ ...groupPoke, user_id: 10002 }, 10002), true)
    assert.equal(isSelfPoke(privatePoke, 10002), false)
    assert.equal(isSelfPoke({ ...privatePoke, sender_id: 10002, user_id: 10001 }, 10002), true)
    assert.equal(isSelfPoke(groupPoke, 0), false)
    assert.equal(isSelfPoke({ post_type: 'notice', notice_type: 'group_ban', user_id: 10002 }, 10002), false)
})

test('事件房间按白名单归属，陌生事件归主人私聊', () => {
    assert.deepEqual(eventRoom(groupPoke, knobs), { type: 'group', id: '20001', name: '' })
    assert.equal(eventRoom({ ...groupPoke, group_id: 999 }, knobs), null)

    assert.deepEqual(eventRoom(privatePoke, knobs), { type: 'private', id: '10001', name: '' })
    assert.equal(eventRoom({ ...privatePoke, user_id: 12345, sender_id: 12345 }, knobs), null)

    assert.deepEqual(eventRoom({
        post_type: 'request', request_type: 'friend', user_id: 12345, comment: '你好', flag: 'x',
    }, knobs), { type: 'private', id: '10001', name: '' })
    assert.deepEqual(eventRoom({
        post_type: 'notice', notice_type: 'notify', sub_type: 'profile_like',
        operator_id: 12345, operator_nick: '路人', times: 2,
    }, knobs), { type: 'private', id: '10001', name: '' })
    assert.deepEqual(eventRoom({
        post_type: 'notice', notice_type: 'friend_add', user_id: 12345,
    }, knobs), { type: 'private', id: '10001', name: '' })
    assert.deepEqual(eventRoom({
        post_type: 'notice', notice_type: 'bot_offline', user_id: 10002,
    }, knobs), { type: 'private', id: '10001', name: '' })
})

test('事件名单支持完整键、大类与前缀', () => {
    assert.equal(eventsWanted(['notify'], 'notify/poke'), true)
    assert.equal(eventsWanted(['notify/poke'], 'notify/title'), false)
    assert.equal(eventsWanted(['notify/title'], 'notify/title'), true)
    assert.equal(eventsWanted(['request'], 'request/friend'), true)
    assert.equal(eventsWanted(['group_ban'], 'group_ban'), true)
})

test('事件分流：wake.on 进入积攒，冷却/免打扰/只记录进入 PendingEvents', () => {
    const wake = decideEvent(privatePoke, knobs, { now: 1000 })
    assert.equal(wake.wake, true)
    assert.equal(wake.reason, 'wake')

    const cooled = decideEvent(privatePoke, knobs, { now: 1000, lastWakeAt: 200 })
    assert.equal(cooled.wake, false)
    assert.equal(cooled.reason, 'cooldown')

    const quiet = decideEvent(privatePoke, knobs, { now: 1000, quiet: true })
    assert.equal(quiet.wake, false)
    assert.equal(quiet.reason, 'quiet')

    const logged = decideEvent({
        post_type: 'notice', notice_type: 'notify', sub_type: 'title',
        group_id: 20001, user_id: 10001, title: '话痨', time: 1798548762,
    }, knobs, { now: 1000 })
    assert.equal(logged.wake, false)
    assert.equal(logged.reason, 'log')

    const blocked = decideEvent({ ...groupPoke, group_id: 999 }, knobs, { now: 1000 })
    assert.equal(blocked.ref, null)
    assert.equal(blocked.reason, 'blocked')

    const unknown = decideEvent({
        post_type: 'notice', notice_type: 'notify', sub_type: 'input_status', user_id: 10001,
    }, knobs, { now: 1000 })
    assert.equal(unknown, null)
})

test('PendingEvents 持久化、取走、按时间去重', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-qq-events-'))
    const file = path.join(dir, 'pending-events.json')
    const store = new PendingEvents(file)
    assert.equal(store.add('private:10001', '[1] 第一条', { tag: 'notify/title', dedupeMs: 1000, at: 100 }), true)
    assert.equal(store.add('private:10001', '[2] 第一条', { tag: 'notify/title', dedupeMs: 1000, at: 200 }), false)
    assert.equal(store.add('private:10001', '[3] 第一条', { tag: 'notify/title', dedupeMs: 1000, at: 1500 }), true)
    assert.equal(store.count('private:10001'), 2)

    const reloaded = new PendingEvents(file)
    assert.deepEqual(reloaded.take('private:10001'), ['[1] 第一条', '[3] 第一条'])
    assert.equal(reloaded.count('private:10001'), 0)
    fs.rmSync(dir, { recursive: true, force: true })
})

function waitFor(predicate, timeoutMs = 1500) {
    return new Promise((resolve, reject) => {
        const started = Date.now()
        const tick = () => {
            if (predicate()) return resolve()
            if (Date.now() - started > timeoutMs) return reject(new Error('waitFor timeout'))
            setTimeout(tick, 5)
        }
        tick()
    })
}

test('事件行进入与群消息相同的醒着/积攒节拍', async () => {
    const flushed = []
    const buffer = new MessageBuffer({
        getKnobs: () => ({ wake: { privateGapMs: 60, groupAwakeMs: 240, groupTriggerMs: 100, stickerHintAfter: 0 } }),
        flush: (ref, text, imageParts) => {
            flushed.push({ ref, text, imageParts })
            return Promise.resolve('')
        },
    })
    const group = { type: 'group', id: '20001', name: '测试群' }
    const eventLine = '[2026:12:29,20:00:00][20001:测试群][QQ 事件]：10001 戳了戳 10002'
    await buffer.push(group, { line: eventLine, imageParts: [] }, { wake: true })
    assert.equal(flushed.length, 0)
    await new Promise(resolve => setTimeout(resolve, 20))
    await buffer.push(group, { line: '普通消息', imageParts: [] }, { wake: false })
    await waitFor(() => flushed.length >= 1)
    assert.match(flushed[0].text, /戳了戳/)
    assert.match(flushed[0].text, /普通消息/)
    buffer.disposeAll()

    const privateFlushed = []
    const privateBuffer = new MessageBuffer({
        getKnobs: () => ({ wake: { privateGapMs: 50 } }),
        flush: (ref, text, imageParts) => {
            privateFlushed.push({ ref, text, imageParts })
            return Promise.resolve('')
        },
    })
    const privateRef = { type: 'private', id: '10001', name: '' }
    await privateBuffer.push(privateRef, { line: '戳一戳事件', imageParts: [] }, { wake: true })
    assert.equal(privateFlushed.length, 0)
    await new Promise(resolve => setTimeout(resolve, 20))
    await privateBuffer.push(privateRef, { line: '随后一句', imageParts: [] }, { wake: false })
    await waitFor(() => privateFlushed.length >= 1)
    assert.match(privateFlushed[0].text, /戳一戳事件[\s\S]*随后一句/)
    privateBuffer.disposeAll()
})

test('联系人卡片全部可读字段进入文本，内部字段不泄漏', () => {
    const payload = JSON.stringify({
        app: 'com.tencent.contact.lua',
        desc: '',
        view: 'contact',
        bizsrc: 'cardshare.cardshare',
        ver: '0.0.0.1',
        prompt: '推荐联系人：小助手',
        config: { token: 'secret-token', ctime: 1798548762 },
        meta: {
            contact: {
                avatar: 'http://thirdqq.qlogo.cn/avatar.png',
                nickname: '小助手',
                contact: '账号：10002',
                tag: '推荐好友',
                tagIcon: null,
                jumpUrl: 'mqqapi://card/show_pslcard?uin=10002',
            },
        },
    })
    const rendered = renderJsonCard(payload)
    assert.match(rendered, /^\[QQ卡片\]/)
    assert.match(rendered, /提示：推荐联系人：小助手/)
    assert.match(rendered, /昵称：小助手/)
    assert.match(rendered, /联系方式：账号：10002/)
    assert.match(rendered, /标签：推荐好友/)
    assert.match(rendered, /链接：mqqapi:\/\/card\/show_pslcard\?uin=10002/)
    assert.doesNotMatch(rendered, /secret-token|qlogo|cardshare|com\.tencent/)
})

test('小程序/新闻/音乐卡片包含平台、正文、分享者与全部链接', () => {
    const miniapp = renderJsonCard(JSON.stringify({
        app: 'com.tencent.miniapp_01',
        prompt: '[QQ小程序]《鸣潮》特别影像记录 | 联邦旧事',
        config: { token: 'abc', width: 0 },
        meta: {
            detail_1: {
                appid: '1109937557',
                appType: 0,
                title: '哔哩哔哩',
                desc: '《鸣潮》特别影像记录 | 联邦旧事',
                icon: 'https://open.gtimg.cn/icon.png',
                preview: 'https://qq.ugcimg.cn/preview.jpg',
                url: 'm.q.qq.com/a/s/676fbc45',
                host: { uin: 30001, nick: '小花' },
                shareTemplateId: '8C8E89B49BE609866298ADDFF2DBABA4',
                qqdocurl: 'https://b23.tv/5yzYetS?share_medium=android',
                showLittleTail: '',
            },
        },
    }))
    for (const expected of [
        '提示：[QQ小程序]《鸣潮》特别影像记录 | 联邦旧事',
        '标题：哔哩哔哩',
        '描述：《鸣潮》特别影像记录 | 联邦旧事',
        '分享者：小花（30001）',
        '链接：m.q.qq.com/a/s/676fbc45',
        '原始链接：https://b23.tv/5yzYetS?share_medium=android',
    ]) assert.ok(miniapp.includes(expected), `缺少 ${expected}\n${miniapp}`)
    assert.doesNotMatch(miniapp, /abc|open\.gtimg|ugcimg|shareTemplate|share_medium=android&share_source=qq/)

    const news = renderJsonCard(JSON.stringify({
        app: 'com.tencent.tuwen.lua',
        prompt: '[分享]Tonight',
        view: 'news',
        meta: {
            news: {
                appid: 100495085,
                title: 'This One (Crying Like A Child)',
                desc: '宇多田ヒカル',
                tag: '网易云音乐',
                jumpUrl: 'https://y.music.163.com/m/song?id=1361336639',
                preview: 'https://pic.ugcimg.cn/preview',
                uin: 30002,
            },
        },
    }))
    for (const expected of [
        '提示：[分享]Tonight', '标题：This One (Crying Like A Child)', '描述：宇多田ヒカル',
        '标签：网易云音乐', '链接：https://y.music.163.com/m/song?id=1361336639', 'QQ号：30002',
    ]) assert.ok(news.includes(expected), `缺少 ${expected}\n${news}`)

    const music = renderJsonCard(JSON.stringify({
        app: 'com.tencent.music.lua',
        prompt: '[分享]忘記，你',
        view: 'music',
        meta: {
            music: {
                appid: 100495085,
                title: '忘記，你',
                desc: 'Adko',
                tag: '网易云音乐',
                jumpUrl: 'https://y.music.163.com/m/song?id=2740583664',
                musicUrl: 'http://music.163.com/song/media/outer/url?id=2740583664',
                preview: 'https://p2.music.126.net/cover.jpg',
            },
        },
    }))
    assert.ok(music.includes('标题：忘記，你'))
    assert.ok(music.includes('描述：Adko'))
    assert.ok(music.includes('链接：https://y.music.163.com/m/song?id=2740583664'))
    assert.ok(music.includes('音频链接：http://music.163.com/song/media/outer/url?id=2740583664'))
})

test('卡片消息段（json/object、xml、ark、markdown、闪传文件）', () => {
    const contact = {
        prompt: '推荐联系人：小助手',
        meta: { contact: { nickname: '小助手', contact: '账号：10002', jumpUrl: 'mqqapi://card/1' } },
    }
    assert.match(renderCardSegment({ type: 'json', data: { data: contact } }), /推荐联系人/)
    assert.match(renderCardSegment({ type: 'json', data: { data: JSON.stringify(contact) } }), /昵称：小助手/)
    assert.match(renderCardSegment({ type: 'json', data: { data: '{broken' } }), /\[QQ卡片（原始内容）\]/)

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<msg serviceID="1" templateID="1" action="web" brief="[分享] 一首歌 &amp; 一段话" url="https://example.com/share?a=1&amp;b=2">
  <item layout="2"><title>忘記，你</title><summary>Adko</summary><picture cover="https://example.com/a.jpg"/></item>
  <source name="网易云音乐"></source>
  <appmsg><title><![CDATA[忘記，你]]></title><desc>Adko</desc><url>https://example.com/share?a=1&amp;b=2</url><source>网易云音乐</source></appmsg>
</msg>`
    const parsedXml = renderXmlCard(xml)
    assert.match(parsedXml, /^\[QQ XML卡片\]/)
    assert.match(parsedXml, /摘要：\[分享\] 一首歌 & 一段话/)
    assert.match(parsedXml, /链接：https:\/\/example\.com\/share\?a=1&b=2/)
    assert.match(parsedXml, /标题：忘記，你/)
    assert.match(parsedXml, /描述：Adko/)
    assert.match(parsedXml, /来源：网易云音乐/)
    assert.doesNotMatch(parsedXml, /<msg|picture/)

    const ark = renderCardSegment({
        type: 'ark',
        data: { data: { prompt: '抽卡结果', kv: [{ key: '结果', value: '金色' }, { key: '次数', value: 10 }] } },
    })
    assert.match(ark, /^\[QQ Ark卡片\]/)
    assert.match(ark, /提示：抽卡结果/)
    assert.match(ark, /结果：金色/)
    assert.match(ark, /次数：10/)

    assert.match(renderCardSegment({ type: 'markdown', data: { content: '## 标题\n正文' } }), /^\[Markdown消息\]\n## 标题/)
    assert.match(renderCardSegment({ type: 'flash_file', data: { title: '旅行照片.zip' } }), /^\[闪传文件\] 旅行照片\.zip$/)
    assert.equal(renderCardSegment({ type: 'text', data: { text: '普通文本' } }), null)
})

test('普通消息段不再只剩占位符：文件、商城表情、回复、窗口抖动、交互按钮', () => {
    assert.equal(segmentText({ type: 'file', data: { name: 'example.apk.1', file_size: 22577519 } }, 10002), '[文件，类型未知，example.apk.1]')
    assert.equal(segmentText({ type: 'file', data: { file: 'README.md' } }, 10002), '[文件，类型未知，README.md]')
    assert.equal(segmentText({ type: 'file', data: {} }, 10002), '[文件]')
    assert.equal(segmentText({ type: 'mface', data: { text: '[狗头]' } }, 10002), '[[狗头]]')
    assert.equal(segmentText({ type: 'mface', data: {} }, 10002), '[表情]')
    assert.equal(segmentText({ type: 'poke', data: {} }, 10002), '[窗口抖动]')
    assert.equal(segmentText({ type: 'inline_keyboard', data: {} }, 10002), '[交互按钮]')
    assert.equal(segmentText({ type: 'forward', data: {} }, 10002), '[合并转发]')
    assert.equal(segmentText({ type: 'reply', data: { id: '42' } }, 10002), '[回复]')
    assert.equal(segmentText({ type: 'reply', data: { id: '42' } }, 10002, new Map([['42', '[回复 小明：在吗]']])), '[回复 小明：在吗]')
    assert.equal(segmentText({ type: 'mystery', data: { text: '未知但可读' } }, 10002), '[mystery] 未知但可读')

    const msg = [
        { type: 'reply', data: { id: '42' } },
        { type: 'at', data: { qq: '10002' } },
        { type: 'text', data: { text: ' 怎么说？' } },
    ]
    assert.equal(renderMessage(msg, 10002, [], new Map([['42', '[回复 小明：在吗]']])), '[回复 小明：在吗]@你 怎么说？')
})

test('触发词只命中不改原句：ASCII 词边界 + 忽略大小写 + 最长优先', () => {
    const k = { access: { triggerNames: ['小助手', '超级小助手', 'deepseek', 'ds'] } }
    assert.equal(matchedTrigger(k, '666 官方的 DeepSeek 也炸了'), 'deepseek')
    assert.equal(matchedTrigger(k, '这个 words 里没有触发词'), '')
    assert.equal(matchedTrigger(k, 'kids 和 ads 也不该唤醒'), '')
    assert.equal(matchedTrigger(k, '超级小助手来了'), '超级小助手')
    assert.equal(matchedTrigger(k, '小助手你过来'), '小助手')
    const original = '我今天用了 deepseek 真的'
    matchedTrigger(k, original)
    assert.equal(original, '我今天用了 deepseek 真的')
})

test('@ 段保留原名：自己用登录昵称，别人用群名片/昵称，取不到才退回', () => {
    const names = new Map([['10002', '小助手'], ['10001', '测试用户']])
    assert.equal(segmentText({ type: 'at', data: { qq: '10002' } }, 10002, null, names), '@小助手')
    assert.equal(segmentText({ type: 'at', data: { qq: '10001' } }, 10002, null, names), '@测试用户')
    assert.equal(segmentText({ type: 'at', data: { qq: '10002' } }, 10002), '@你')
    assert.equal(segmentText({ type: 'at', data: { qq: '10001' } }, 10002), '@10001')
    assert.equal(segmentText({ type: 'at', data: { qq: 'all' } }, 10002, null, names), '@全体成员')
})

test('群唤醒只认 @机器人：@别人时触发词失效，但仍进上下文', () => {
    const SELF = '3244817218'
    const atBot = { type: 'at', data: { qq: SELF } }
    const atOther = { type: 'at', data: { qq: '10001' } }
    const atAll = { type: 'at', data: { qq: 'all' } }
    const text = text => [{ type: 'text', data: { text } }]

    // 被 @ 机器人：一定唤醒（哪怕同时 @ 了别人）
    assert.equal(groupWakeDecision({ message: [atBot] }, SELF, ''), true)
    assert.equal(groupWakeDecision({ message: [atBot, atOther] }, SELF, ''), true)
    // @ 别人：只进上下文，不唤醒——就算消息里带触发词
    assert.equal(groupWakeDecision({ message: [atOther, text('我没有虐待大肥鱼')] }, SELF, '大肥鱼'), false)
    assert.equal(groupWakeDecision({ message: [atOther, text('你好')] }, SELF, ''), false)
    // 没 @ 任何人：触发词命中才唤醒
    assert.equal(groupWakeDecision({ message: text('大肥鱼出来玩') }, SELF, '大肥鱼'), true)
    assert.equal(groupWakeDecision({ message: text('大家好') }, SELF, ''), false)
    // @全体成员不算 @ 别人，触发词照常生效
    assert.equal(groupWakeDecision({ message: [atAll, text('大肥鱼看看')] }, SELF, '大肥鱼'), true)
})

test('群戳一戳只认戳机器人：戳别人的降级为只记录（poke_target）', () => {
    // 戳机器人：唤醒
    const pokeMe = { ...groupPoke, target_id: 10002 }
    const wakeMe = decideEvent(pokeMe, knobs, { now: 1000, selfUin: '10002' })
    assert.equal(wakeMe.wake, true)
    assert.equal(wakeMe.reason, 'wake')

    // 戳别人：不唤醒，落 PendingEvents 进上下文
    const wakeOther = decideEvent({ ...groupPoke, target_id: 2116189241 }, knobs, { now: 1000, selfUin: '10002' })
    assert.equal(wakeOther.wake, false)
    assert.equal(wakeOther.reason, 'poke_target')

    // 私聊戳一戳不受影响（目标就是对方/机器人二选一）
    const privateWake = decideEvent(privatePoke, knobs, { now: 1000, selfUin: '10002' })
    assert.equal(privateWake.wake, true)

    // 不传 selfUin 保持旧行为（兼容旧调用）
    const legacy = decideEvent(groupPoke, knobs, { now: 1000 })
    assert.equal(legacy.wake, true)
})

test('群事件指向性：主角不是机器人或房间广播一律只记录（not_addressee）', () => {
    const wideKnobs = { ...knobs, wake: { ...knobs.wake, on: ['notify/poke', 'group_ban', 'group_increase', 'group_msg_emoji_like', 'group_recall'] } }
    const self = '10002'

    // 表情回应：就算在 wake.on 里也只记录（别人的消息被贴表情，与机器人无关）
    const reaction = decideEvent({
        post_type: 'notice', notice_type: 'group_msg_emoji_like',
        group_id: 20001, user_id: 3826367192, message_id: 100200300, emoji_id: '66',
        time: 1798548762,
    }, wideKnobs, { now: 1000, selfUin: self })
    assert.equal(reaction.wake, false)
    assert.equal(reaction.reason, 'not_addressee')

    // 有主角的事件：主角是别人才过滤，是机器人就照常唤醒
    const banOther = decideEvent({
        post_type: 'notice', notice_type: 'group_ban',
        group_id: 20001, user_id: 10001, duration: 60, time: 1798548762,
    }, wideKnobs, { now: 1000, selfUin: self })
    assert.equal(banOther.wake, false)
    assert.equal(banOther.reason, 'not_addressee')

    const banMe = decideEvent({
        post_type: 'notice', notice_type: 'group_ban',
        group_id: 20001, user_id: 10002, duration: 60, time: 1798548762,
    }, wideKnobs, { now: 1000, selfUin: self })
    assert.equal(banMe.wake, true)
    assert.equal(banMe.reason, 'wake')

    // 入群的是别人：只记录；机器人自己入群：唤醒
    const joinOther = decideEvent({
        post_type: 'notice', notice_type: 'group_increase', sub_type: 'approve',
        group_id: 20001, user_id: 10001, time: 1798548762,
    }, wideKnobs, { now: 1000, selfUin: self })
    assert.equal(joinOther.wake, false)
    assert.equal(joinOther.reason, 'not_addressee')

    // 房间广播：撤回谁的消息都只记录
    const recall = decideEvent({
        post_type: 'notice', notice_type: 'group_recall',
        group_id: 20001, user_id: 10001, message_id: 100200300, time: 1798548762,
    }, wideKnobs, { now: 1000, selfUin: self })
    assert.equal(recall.wake, false)
    assert.equal(recall.reason, 'not_addressee')

    // 不传 selfUin 时不过滤（兼容旧调用）
    const legacyReaction = decideEvent({
        post_type: 'notice', notice_type: 'group_msg_emoji_like',
        group_id: 20001, user_id: 3826367192, message_id: 100200300, emoji_id: '66',
        time: 1798548762,
    }, wideKnobs, { now: 1000 })
    assert.equal(legacyReaction.wake, true)
})
