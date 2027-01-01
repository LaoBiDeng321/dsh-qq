import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Config_error, read_config, read_raw, save_config, INACTIVE_PATHS } from '../lib/config/config.mjs'

function workspace(raw) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-qq-config-test-'))
  if (raw !== undefined) fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(raw, null, 2))
  return dir
}

const raw_sample = {
  onebot: { url: 'ws://127.0.0.1:3001/', botUin: '10001', token: 'secret-token-value' },
  access: { owners: '123456', groups: [900001], triggerNames: '小助手, 在吗' },
  quietHours: { enabled: true, start: '00:00', end: '06:30' },
  reply: { typingDelayMs: 1500, ackAfterMs: 800, idleGraceMs: 7000, maxChunks: 9, chunkChars: 1200, maxBubbles: 5, plainMarkdown: true, turnTimeoutMs: 0 },
  delays: { enabled: false },
  context: { defaultDepth: 14 },
  wake: { sleep: { enabled: true, bedBeforeMinutes: 60, wakeAfterMinutes: 30 }, chance: 0.25, awakeMs: 90000, tickMs: 5000, defaultGroup: true, groupAwakeMs: 120000, groupTriggerMs: 60000, privateGapMs: 15000, stickerHintAfter: 5, cooldownMs: 30000, logDedupeMs: 30000, on: ['message/private'], log: ['message/private', 'message/group'] },
  randomWake: { enabled: true, private: true, group: false, meanMinutes: 300, minMinutes: 120, maxMinutes: 480, dailyMax: 2, tickSeconds: 60 },
  stickers: { dir: 'C:/Users/1/.dsh/qq-stickers' },
  workspaceRoot: 'C:/Users/1/.dsh/qq-hosts',
  personasRoot: 'C:/Users/1/.dsh/personas',
  persona: 'default',
  stickerEmbed: { node: 'E:/node/node.exe', script: 'C:/plugins/embed.mjs' },
  caption: { enabled: true, cwd: 'C:/work/caption', batch: 60, gapMs: 250 },
  future_unknown: { keep: true },
}

test('read normalizes legacy lists without exposing token', () => {
  const dir = workspace(raw_sample)
  const config = read_config(dir, {})
  assert.deepEqual(config.values.access, { owners: ['123456'], guests: [], groups: ['900001'], triggerNames: ['小助手', '在吗'] })
  assert.equal(config.meta.token_source, 'config')
  assert.equal(config.meta.token_in_config, true)
  assert.equal(JSON.stringify(config).includes('secret-token-value'), false)
  assert.deepEqual(config.values.wake.sleep, { enabled: true, group: true, guests: true, bedBeforeMinutes: 60, wakeAfterMinutes: 30 })
  const expected_inactive = [
    'delays.enabled', 'context.defaultDepth', 'reply.typingDelayMs', 'reply.ackAfterMs', 'reply.idleGraceMs', 'reply.maxChunks',
    'wake.chance', 'wake.awakeMs', 'wake.tickMs', 'wake.defaultGroup',
  ]
  assert.deepEqual(config.meta.inactive_fields, expected_inactive)
  assert.equal(INACTIVE_PATHS.includes('wake.groupAwakeMs'), false)
  assert.equal(INACTIVE_PATHS.includes('reply.chunkChars'), false)
  assert.equal(INACTIVE_PATHS.includes('wake.sleep.enabled'), false)
})

test('save repairs lists, applies hot changes, preserves token and inactive keys', () => {
  const dir = workspace(raw_sample)
  const result = save_config(dir, {
    onebot: { url: 'ws://127.0.0.1:3001/', botUin: '10001' },
    access: { owners: '123456，234567', groups: '900001、900002', triggerNames: '小助手, 新名字' },
    reply: { chunkChars: 1500 },
    wake: { groupAwakeMs: 90000, awakeMs: 1, sleep: { enabled: false, bedBeforeMinutes: 30, wakeAfterMinutes: 10 } },
  }, {})
  assert.equal(result.saved, true)
  assert.equal(result.changed.hot_changed, true)
  assert.equal(result.changed.reload_required, false)
  assert.deepEqual(result.values.access.owners, ['123456', '234567'])
  assert.deepEqual(result.values.access.groups, ['900001', '900002'])
  assert.equal(result.values.reply.chunkChars, 1500)
  assert.equal(result.values.wake.groupAwakeMs, 90000)
  const raw = read_raw(dir)
  assert.equal(raw.onebot.token, 'secret-token-value')
  assert.equal(raw.access.owners.length, 2)
  // wake.sleep is live config now; inactive legacy keys and unknown keys stay untouched.
  assert.deepEqual(result.values.wake.sleep, { enabled: false, group: true, guests: true, bedBeforeMinutes: 30, wakeAfterMinutes: 10 })
  assert.deepEqual(raw.wake.sleep, { enabled: false, group: true, guests: true, bedBeforeMinutes: 30, wakeAfterMinutes: 10 })
  // The dead field submitted via API is ignored; the original raw value is untouched.
  assert.equal(raw.wake.awakeMs, raw_sample.wake.awakeMs)
  assert.equal(raw.wake.chance, 0.25)
  assert.equal(raw.reply.typingDelayMs, 1500)
  assert.deepEqual(raw.future_unknown, { keep: true })
  assert.equal(raw.onebot.token, 'secret-token-value')
  assert.equal(fs.existsSync(path.join(dir, 'config.json.bak')), true)
})

test('reload flag on connection change and token update/clear', () => {
  const dir = workspace(raw_sample)
  const changed = save_config(dir, { onebot: { url: 'ws://127.0.0.1:3002/' } }, {})
  assert.equal(changed.changed.reload_required, true)
  const updated = save_config(dir, { onebot: { token: ' new-token ' } }, {})
  assert.equal(read_raw(dir).onebot.token, 'new-token')
  assert.equal(updated.meta.token_source, 'config')
  const cleared = save_config(dir, { clearToken: true }, {})
  assert.equal(Object.hasOwn(read_raw(dir).onebot, 'token'), false)
  assert.equal(cleared.meta.token_source, 'none')
  assert.equal(JSON.stringify(cleared).includes('new-token'), false)
})

test('guest whitelist is normalized, saved and cannot overlap with admins', () => {
  const dir = workspace(raw_sample)
  const saved = save_config(dir, {
    access: { owners: '123456, 234567', guests: '345678，456789', groups: ['900001'], triggerNames: ['小助手'] },
  }, {})
  assert.deepEqual(saved.values.access.owners, ['123456', '234567'])
  assert.deepEqual(saved.values.access.guests, ['345678', '456789'])
  assert.deepEqual(read_raw(dir).access.guests, ['345678', '456789'])
  assert.throws(
    () => save_config(dir, { access: { guests: ['123456'] } }, {}),
    error => error instanceof Config_error && error.field === 'access.guests' && /不能同时在管理员和访客名单中/.test(error.message),
  )
  assert.throws(
    () => save_config(dir, { access: { guests: ['abc'] } }, {}),
    error => error instanceof Config_error && error.field === 'access.guests' && /不是有效的 QQ 号/.test(error.message),
  )
})

test('invalid input throws and leaves file byte-for-byte intact', () => {
  const dir = workspace(raw_sample)
  const file = path.join(dir, 'config.json')
  const before = fs.readFileSync(file, 'utf8')
  assert.throws(() => save_config(dir, { onebot: { botUin: 'abc' } }, {}), Config_error)
  assert.throws(() => save_config(dir, { reply: { chunkChars: 50, maxBubbles: 10 } }, {}), Config_error)
  assert.throws(() => save_config(dir, { randomWake: { minMinutes: 300, maxMinutes: 100 } }, {}), Config_error)
  assert.throws(() => save_config(dir, { quietHours: { start: '25:00' } }, {}), Config_error)
  assert.throws(() => save_config(dir, { onebot: { token: 'x', }, clearToken: true }, {}), Config_error)
  assert.throws(() => save_config(dir, { wake: { sleep: { bedBeforeMinutes: 241 } } }, {}), Config_error)
  assert.throws(() => save_config(dir, { wake: { sleep: { wakeAfterMinutes: -1 } } }, {}), Config_error)
  assert.throws(() => save_config(dir, { wake: { sleep: { enabled: 'yes' } } }, {}), Config_error)
  assert.equal(fs.readFileSync(file, 'utf8'), before)
})

test('partial wake.sleep update keeps other sleep fields and unknown legacy sleep keys', () => {
  const dir = workspace({
    onebot: { url: 'ws://127.0.0.1:3001/', botUin: '10001' },
    wake: { sleep: { enabled: true, bedBeforeMinutes: 60, wakeAfterMinutes: 30, legacyNote: 'keep' } },
  })
  const result = save_config(dir, { wake: { sleep: { wakeAfterMinutes: 0 } } }, {})
  assert.deepEqual(result.values.wake.sleep, { enabled: true, group: true, guests: true, bedBeforeMinutes: 60, wakeAfterMinutes: 0 })
  assert.deepEqual(read_raw(dir).wake.sleep, { enabled: true, group: true, guests: true, bedBeforeMinutes: 60, wakeAfterMinutes: 0, legacyNote: 'keep' })
  assert.equal(result.changed.hot_changed, true)
})

test('defaults work without config and caption.cwd empty clears raw field', () => {
  const dir = workspace({
    onebot: { url: 'ws://127.0.0.1:3001/', botUin: '10001' },
    caption: { enabled: false, cwd: 'C:/work/caption', batch: 60, gapMs: 250 },
    stickerEmbed: { node: 'E:/node/node.exe', script: 'x.mjs' },
  })
  const config = read_config(dir, {})
  assert.equal(config.values.caption.cwd, 'C:/work/caption')
  const result = save_config(dir, { caption: { cwd: '' }, stickerEmbed: { node: '', script: '' } }, {})
  assert.equal(result.values.caption.cwd, '')
  assert.equal(result.values.stickerEmbed.node, '')
  assert.equal(result.values.stickerEmbed.script, '')
  assert.equal(Object.hasOwn(read_raw(dir).caption, 'cwd'), false)
  assert.equal(Object.hasOwn(read_raw(dir).stickerEmbed, 'node'), false)
  assert.equal(Object.hasOwn(read_raw(dir).stickerEmbed, 'script'), false)
  const fresh_dir = workspace()
  const fresh = read_config(fresh_dir, {})
  assert.equal(fresh.values.onebot.url, 'ws://127.0.0.1:3001/')
  assert.equal(fresh.values.onebot.botUin, '')
  assert.equal(fresh.values.reply.chunkChars, 1200)
  assert.deepEqual(fresh.values.wake.sleep, { enabled: true, group: true, guests: true, bedBeforeMinutes: 5, wakeAfterMinutes: 1 })
})

test('render settings have defaults, save partially and reject out-of-range values', () => {
  const dir = workspace({ onebot: { url: 'ws://127.0.0.1:3001/', botUin: '10001' } })
  const defaults = read_config(dir, {})
  assert.deepEqual(defaults.values.render, { theme: 'light', width: 820, maxPageHeight: 1100, fontSize: 24, paginate: true, paginateMode: 'strict' })
  const saved = save_config(dir, { render: { theme: 'dark', fontSize: 30 } }, {})
  assert.deepEqual(saved.values.render, { theme: 'dark', width: 820, maxPageHeight: 1100, fontSize: 30, paginate: true, paginateMode: 'strict' })
  const nopage = save_config(dir, { render: { paginate: false } }, {})
  assert.equal(nopage.values.render.paginate, false)
  assert.equal(nopage.values.render.theme, 'dark')
  assert.throws(() => save_config(dir, { render: { paginate: 'yes' } }, {}), Config_error)
  const packed = save_config(dir, { render: { paginateMode: 'pack_siblings' } }, {})
  assert.equal(packed.values.render.paginateMode, 'pack_siblings')
  assert.throws(() => save_config(dir, { render: { paginateMode: 'bogus' } }, {}), Config_error)
  // 再存一次别的字段，render 已保存的值不能被冲回默认
  const again = save_config(dir, { reply: { chunkChars: 900 } }, {})
  assert.equal(again.values.render.theme, 'dark')
  assert.equal(again.values.render.fontSize, 30)
  const system = save_config(dir, { render: { theme: 'system' } }, {})
  assert.equal(system.values.render.theme, 'system')
  assert.equal(read_config(dir, {}).values.render.theme, 'system')
  // 文件里的坏值读出时回退默认，校验时明确报错
  const bad_dir = workspace({ render: { theme: 'neon', width: 'x', maxPageHeight: 99999, fontSize: 6 } })
  const fallback = read_config(bad_dir, {})
  assert.equal(fallback.values.render.theme, 'light')
  assert.equal(fallback.values.render.width, 820)
  assert.equal(fallback.values.render.paginateMode, 'strict')
  const bad_mode_dir = workspace({ render: { paginateMode: 'bogus' } })
  assert.equal(read_config(bad_mode_dir, {}).values.render.paginateMode, 'strict')
  assert.throws(() => save_config(dir, { render: { theme: 'neon' } }, {}), Config_error)
  assert.throws(() => save_config(dir, { render: { width: 100 } }, {}), Config_error)
  assert.throws(() => save_config(dir, { render: { maxPageHeight: 9000 } }, {}), Config_error)
  assert.throws(() => save_config(dir, { render: { fontSize: 8 } }, {}), Config_error)
})

test('prompt injection settings default on, save partially and reject non-boolean values', () => {
  const dir = workspace({ onebot: { url: 'ws://127.0.0.1:3001/', botUin: '10001' } })
  const defaults = read_config(dir, {})
  assert.deepEqual(defaults.values.promptInjection, { time: true, chatType: true, identity: true })
  const saved = save_config(dir, { promptInjection: { time: false, identity: false } }, {})
  assert.deepEqual(saved.values.promptInjection, { time: false, chatType: true, identity: false })
  assert.equal(saved.changed.reload_required, false)
  const again = save_config(dir, { reply: { chunkChars: 900 } }, {})
  assert.deepEqual(again.values.promptInjection, { time: false, chatType: true, identity: false })
  assert.throws(() => save_config(dir, { promptInjection: { time: 'no' } }, {}), Config_error)
})

test('broken JSON is reported, never overwritten', () => {
  const dir = workspace()
  fs.writeFileSync(path.join(dir, 'config.json'), '{oops', 'utf8')
  assert.throws(() => read_config(dir, {}), /不是有效的 JSON/)
  assert.throws(() => save_config(dir, {}, {}), /不是有效的 JSON/)
  assert.equal(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'), '{oops')
})
