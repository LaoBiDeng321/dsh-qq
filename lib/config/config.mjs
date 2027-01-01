import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const APP_DIR_NAME = 'dsh-qq'

export class Config_error extends Error {
  constructor(message, field = '') {
    super(message)
    this.name = 'Config_error'
    this.field = field
  }
}

function is_plain(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function own(obj, key) {
  return is_plain(obj) && Object.hasOwn(obj, key)
}

function bool_of(value, fallback) {
  return typeof value === 'boolean' ? value : fallback
}

function num_of(value, fallback) {
  const number = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(number) ? number : fallback
}

function text_of(value, fallback = '') {
  return typeof value === 'string' ? value : fallback
}

function path_of(value, fallback) {
  return text_of(value, fallback).replace(/\\/g, '/')
}

function list_from(value) {
  if (Array.isArray(value)) return value.map(item => String(item).trim()).filter(Boolean)
  if (typeof value === 'string') {
    return value.split(/[,，、\n]+/).map(item => item.trim()).filter(Boolean)
  }
  if (typeof value === 'number') return [String(value)]
  return []
}

function persona_key(raw) {
  const explicit = String(raw?.persona ?? '').trim()
  if (explicit !== '') {
    const safe = explicit.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/^[.\s]+|[.\s]+$/g, '')
    if (safe !== '') return safe
  }
  return 'default'
}

export function resolve_state_dir(env = process.env) {
  if (typeof env.DSH_QQ_STATE_DIR === 'string' && env.DSH_QQ_STATE_DIR.trim() !== '') {
    return env.DSH_QQ_STATE_DIR
  }
  const home = typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim() !== ''
    ? env.DSH_HOME
    : path.join(os.homedir(), '.dsh')
  return path.join(home, APP_DIR_NAME)
}

function defaults_of(env) {
  const home = typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim() !== ''
    ? env.DSH_HOME
    : path.join(os.homedir(), '.dsh')
  return {
    onebot: { url: 'ws://127.0.0.1:3001/', botUin: '' },
    access: { owners: [], guests: [], groups: [], triggerNames: [] },
    quietHours: { enabled: true, start: '00:00', end: '06:30' },
    reply: { chunkChars: 1200, maxBubbles: 5, plainMarkdown: true, turnTimeoutMs: 0 },
    render: { theme: 'light', width: 820, maxPageHeight: 1100, fontSize: 24, paginate: true, paginateMode: 'strict' },
    wake: {
      groupAwakeMs: 120000,
      groupTriggerMs: 60000,
      privateGapMs: 15000,
      inputStatusTtlMs: 10000,
      stickerHintAfter: 5,
      cooldownMs: 30000,
      logDedupeMs: 30000,
      on: [],
      log: [],
      sleep: { enabled: true, bedBeforeMinutes: 5, wakeAfterMinutes: 1, group: true, guests: true },
    },
    randomWake: {
      enabled: true,
      private: true,
      group: false,
      meanMinutes: 300,
      minMinutes: 120,
      maxMinutes: 480,
      dailyMax: 2,
      tickSeconds: 60,
    },
    // 默认阈值说明：contextPercent=70 是给不参与上下文压缩的那部分上下文预留余量；
    // packageMb=7 是模型请求体峰值上限（MiB，字段名沿用旧称，实际不是会话文件大小），
    // 比 8 MiB 本地硬上限低 1 MiB。详见 lib/config/knobs.mjs 与 lib/chat/handover.mjs。
    handover: { enabled: true, contextPercent: 70, packageMb: 7 },
    // 唤醒提示词抬头注入：时间、群聊/私聊、会话身份各自独立开关。
    promptInjection: { time: true, chatType: true, identity: true },
    stickers: {
      dir: env.DSH_QQ_STICKER_DIR || path.join(home, 'qq-stickers'),
    },
    workspaceRoot: env.DSH_QQ_WORKSPACE_ROOT || path.join(home, 'qq-hosts'),
    personasRoot: env.DSH_QQ_PERSONAS_ROOT || path.join(home, 'personas'),
    stickerEmbed: { node: '', script: '' },
    caption: { enabled: false, cwd: '', batch: 60, gapMs: 250 },
  }
}

function config_file(state_dir) {
  return path.join(state_dir, 'config.json')
}

/** Read raw JSON. Returns {} only when the file does not exist yet. */
export function read_raw(state_dir) {
  const file = config_file(state_dir)
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (error) {
    if (error && error.code === 'ENOENT') return {}
    throw new Config_error(`读取配置文件失败：${error?.message ?? '未知错误'}`)
  }
  try {
    const parsed = JSON.parse(text)
    if (!is_plain(parsed)) throw new Error('not an object')
    return parsed
  } catch {
    throw new Config_error('config.json 不是有效的 JSON 对象；请先修复文件，本页不会覆盖它')
  }
}

/** The same OneBot token fallback that dsh-qq uses. Kept private, never returned. */
function auto_token_of(state_dir, bot_uin, url) {
  const file = path.join(path.resolve(state_dir, '..'), 'snowluma-runtime', 'config', `onebot_${bot_uin}.json`)
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    const servers = parsed?.networks?.wsServers
    if (!Array.isArray(servers) || servers.length === 0) return ''
    let port = ''
    try { port = new URL(url).port } catch { port = '' }
    const match = servers.find(server => String(server?.port ?? '') === String(port))
    return String((match ?? servers[0])?.accessToken ?? '')
  } catch {
    return ''
  }
}

/**
 * Merge the raw file with effective defaults. Legacy string allow-lists are
 * shown as arrays, because dsh-qq expects arrays at runtime.
 */
export function normalize_config(state_dir, raw = read_raw(state_dir), env = process.env) {
  const D = defaults_of(env)
  const r = is_plain(raw) ? raw : {}
  const onebot = is_plain(r.onebot) ? r.onebot : {}
  const access = is_plain(r.access) ? r.access : {}
  const quiet = is_plain(r.quietHours) ? r.quietHours : {}
  const reply = is_plain(r.reply) ? r.reply : {}
  const render = is_plain(r.render) ? r.render : {}
  const wake = is_plain(r.wake) ? r.wake : {}
  const random = is_plain(r.randomWake) ? r.randomWake : {}
  const handover = is_plain(r.handover) ? r.handover : {}
  const injection = is_plain(r.promptInjection) ? r.promptInjection : {}
  const stickers = is_plain(r.stickers) ? r.stickers : {}
  const embed = is_plain(r.stickerEmbed) ? r.stickerEmbed : {}
  const caption = is_plain(r.caption) ? r.caption : {}

  const values = {
    onebot: {
      url: text_of(onebot.url, D.onebot.url),
      botUin: onebot.botUin === undefined || onebot.botUin === null ? D.onebot.botUin : String(onebot.botUin),
    },
    access: {
      owners: list_from(access.owners ?? D.access.owners),
      guests: list_from(access.guests ?? D.access.guests),
      groups: list_from(access.groups ?? D.access.groups),
      triggerNames: list_from(access.triggerNames ?? D.access.triggerNames),
    },
    quietHours: {
      enabled: bool_of(quiet.enabled, D.quietHours.enabled),
      start: text_of(quiet.start, D.quietHours.start),
      end: text_of(quiet.end, D.quietHours.end),
    },
    reply: {
      chunkChars: num_of(reply.chunkChars, D.reply.chunkChars),
      maxBubbles: num_of(reply.maxBubbles, D.reply.maxBubbles),
      plainMarkdown: bool_of(reply.plainMarkdown, D.reply.plainMarkdown),
      turnTimeoutMs: num_of(reply.turnTimeoutMs, D.reply.turnTimeoutMs),
    },
    render: {
      theme: render.theme === 'dark' || render.theme === 'light' || render.theme === 'system' ? render.theme : D.render.theme,
      width: num_of(render.width, D.render.width),
      maxPageHeight: num_of(render.maxPageHeight, D.render.maxPageHeight),
      fontSize: num_of(render.fontSize, D.render.fontSize),
      paginate: bool_of(render.paginate, D.render.paginate),
      paginateMode: render.paginateMode === 'pack_siblings' ? 'pack_siblings' : 'strict',
    },
    wake: {
      groupAwakeMs: num_of(wake.groupAwakeMs, D.wake.groupAwakeMs),
      groupTriggerMs: num_of(wake.groupTriggerMs, D.wake.groupTriggerMs),
      privateGapMs: num_of(wake.privateGapMs, D.wake.privateGapMs),
      inputStatusTtlMs: num_of(wake.inputStatusTtlMs, D.wake.inputStatusTtlMs),
      stickerHintAfter: num_of(wake.stickerHintAfter, D.wake.stickerHintAfter),
      cooldownMs: num_of(wake.cooldownMs, D.wake.cooldownMs),
      logDedupeMs: num_of(wake.logDedupeMs, D.wake.logDedupeMs),
      on: list_from(wake.on ?? D.wake.on),
      log: list_from(wake.log ?? D.wake.log),
      sleep: {
        enabled: bool_of(wake.sleep?.enabled, D.wake.sleep.enabled),
        group: bool_of(wake.sleep?.group, D.wake.sleep.group),
        guests: bool_of(wake.sleep?.guests, D.wake.sleep.guests),
        bedBeforeMinutes: num_of(wake.sleep?.bedBeforeMinutes, D.wake.sleep.bedBeforeMinutes),
        wakeAfterMinutes: num_of(wake.sleep?.wakeAfterMinutes, D.wake.sleep.wakeAfterMinutes),
      },
    },
    randomWake: {
      enabled: bool_of(random.enabled, D.randomWake.enabled),
      private: bool_of(random.private, D.randomWake.private),
      group: bool_of(random.group, D.randomWake.group),
      meanMinutes: num_of(random.meanMinutes, D.randomWake.meanMinutes),
      minMinutes: num_of(random.minMinutes, D.randomWake.minMinutes),
      maxMinutes: num_of(random.maxMinutes, D.randomWake.maxMinutes),
      dailyMax: num_of(random.dailyMax, D.randomWake.dailyMax),
      tickSeconds: num_of(random.tickSeconds, D.randomWake.tickSeconds),
    },
    handover: {
      enabled: bool_of(handover.enabled, D.handover.enabled),
      contextPercent: num_of(handover.contextPercent, D.handover.contextPercent),
      packageMb: num_of(handover.packageMb, D.handover.packageMb),
    },
    promptInjection: {
      time: bool_of(injection.time, D.promptInjection.time),
      chatType: bool_of(injection.chatType, D.promptInjection.chatType),
      identity: bool_of(injection.identity, D.promptInjection.identity),
    },
    persona: persona_key(r),
    workspaceRoot: path_of(r.workspaceRoot, D.workspaceRoot),
    personasRoot: path_of(r.personasRoot, D.personasRoot),
    stickers: {
      dir: path_of(stickers.dir, D.stickers.dir),
    },
    stickerEmbed: {
      node: text_of(embed.node, D.stickerEmbed.node),
      script: text_of(embed.script, D.stickerEmbed.script),
    },
    caption: {
      enabled: bool_of(caption.enabled, D.caption.enabled),
      cwd: text_of(caption.cwd, D.caption.cwd),
      batch: num_of(caption.batch, D.caption.batch),
      gapMs: num_of(caption.gapMs, D.caption.gapMs),
    },
  }

  const raw_token = onebot.token === undefined || onebot.token === null ? '' : String(onebot.token)
  const auto_token = raw_token === '' ? auto_token_of(state_dir, values.onebot.botUin, values.onebot.url) : ''
  const token_source = raw_token !== '' ? 'config' : (auto_token !== '' ? 'snowluma' : 'none')
  return { values, token_source }
}

/** Old keys still present in the file that the current dsh-qq never reads. */
export const INACTIVE_PATHS = [
  'delays.enabled',
  'delays.minSeconds',
  'delays.maxSeconds',
  'delays.typingDelayMs',
  'context.defaultDepth',
  'reply.typingDelayMs',
  'reply.ackAfterMs',
  'reply.idleGraceMs',
  'reply.maxChunks',
  'wake.chance',
  'wake.awakeMs',
  'wake.tickMs',
  'wake.defaultGroup',
]

function has_path(raw, dotted) {
  let cursor = raw
  for (const part of dotted.split('.')) {
    if (!own(cursor, part)) return false
    cursor = cursor[part]
  }
  return true
}

export function inactive_present(raw) {
  return INACTIVE_PATHS.filter(item => has_path(raw, item))
}

export function read_config(state_dir, env = process.env) {
  const raw = read_raw(state_dir)
  const { values, token_source } = normalize_config(state_dir, raw, env)
  let mtime = null
  try { mtime = fs.statSync(config_file(state_dir)).mtime.toISOString() } catch { /* new file */ }
  return {
    values,
    meta: {
      config_path: config_file(state_dir),
      updated_at: mtime,
      token_source,
      token_in_config: token_source === 'config',
      inactive_fields: inactive_present(raw),
      effective_delay_seconds: 5,
    },
  }
}

function fail(field, message) {
  throw new Config_error(message, field)
}

function text_value(value, field, label, { min = 0, max = 1024 } = {}) {
  if (typeof value !== 'string') fail(field, `${label}必须是文本`)
  const text = value.trim()
  if (text.length < min) fail(field, `${label}不能为空`)
  if (text.length > max) fail(field, `${label}过长（最多 ${max} 个字符）`)
  if (/[\u0000-\u001f\u007f]/.test(text)) fail(field, `${label}不能包含控制字符`)
  return text
}

function bool_value(value, field, label) {
  if (typeof value !== 'boolean') fail(field, `${label}必须是开关值`)
  return value
}

function int_value(value, field, label, min, max) {
  const number = typeof value === 'number' ? value : Number(String(value ?? '').trim())
  if (!Number.isInteger(number) || number < min || number > max) {
    fail(field, `${label}应为 ${min}–${max} 的整数`)
  }
  return number
}

function list_value(value) {
  if (Array.isArray(value)) return value
  if (typeof value === 'string') return list_from(value)
  return []
}

function id_list(value, field, label) {
  const list = [...new Set(list_value(value).map(item => String(item).trim()).filter(Boolean))]
  if (list.length > 500) fail(field, `${label}最多 500 个`)
  for (const item of list) {
    if (!/^\d{5,12}$/.test(item)) fail(field, `${label}中的“${item}”不是有效的 QQ 号（5–12 位数字）`)
  }
  return list
}

function trigger_list(value, field) {
  const list = [...new Set(list_value(value).map(item => String(item).trim()).filter(Boolean))]
  if (list.length > 100) fail(field, '触发词最多 100 个')
  for (const item of list) {
    if (item.length > 64) fail(field, `触发词“${item.slice(0, 16)}…”过长（最多 64 个字符）`)
    if (/[\u0000-\u001f\u007f]/.test(item)) fail(field, '触发词不能包含控制字符')
  }
  return list
}

function event_list(value, field, label) {
  const list = [...new Set(list_value(value).map(item => String(item).trim()).filter(Boolean))]
  if (list.length > 100) fail(field, `${label}最多 100 项`)
  for (const item of list) {
    if (!/^[a-z][a-z0-9_]*(?:\/[a-z0-9_]+)?$/.test(item)) {
      fail(field, `${label}中的“${item}”不是有效的事件键`)
    }
  }
  return list
}

function clock_value(value, field, label) {
  const text = text_value(value, field, label, { min: 1, max: 5 })
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(text)) fail(field, `${label}应为 HH:MM（24 小时制）`)
  return text
}

function path_value(value, field, label) {
  const text = text_value(value, field, label, { min: 1, max: 1024 }).replace(/\\/g, '/')
  if (/[<>|"?*]/.test(text)) fail(field, `${label}包含 Windows 路径不允许的字符`)
  return text
}

function optional_text(value, field, label) {
  if (value === undefined) return ''
  if (typeof value !== 'string') fail(field, `${label}必须是文本`)
  const text = value.trim()
  if (text.length > 1024) fail(field, `${label}过长（最多 1024 个字符）`)
  if (/[\u0000-\u001f\u007f]/.test(text)) fail(field, `${label}不能包含控制字符`)
  return text
}

function token_value(value) {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') fail('onebot.token', 'OneBot 令牌必须是文本')
  if (value.length > 512) fail('onebot.token', 'OneBot 令牌过长（最多 512 个字符）')
  if (/[\u0000-\u001f\u007f]/.test(value)) fail('onebot.token', 'OneBot 令牌不能包含控制字符')
  return value.trim()
}

/** Validate a complete editable draft. Returns canonical values for writing. */
export function validate_values(input) {
  if (!is_plain(input)) fail('', '提交的配置格式不正确')
  const onebot = is_plain(input.onebot) ? input.onebot : {}
  const access = is_plain(input.access) ? input.access : {}
  const quiet = is_plain(input.quietHours) ? input.quietHours : {}
  const reply = is_plain(input.reply) ? input.reply : {}
  const render = is_plain(input.render) ? input.render : {}
  const wake = is_plain(input.wake) ? input.wake : {}
  const random = is_plain(input.randomWake) ? input.randomWake : {}
  const handover = is_plain(input.handover) ? input.handover : {}
  const injection = is_plain(input.promptInjection) ? input.promptInjection : {}
  const embed = is_plain(input.stickerEmbed) ? input.stickerEmbed : {}
  const caption = is_plain(input.caption) ? input.caption : {}

  const url = text_value(onebot.url, 'onebot.url', 'OneBot 地址', { min: 1, max: 2048 })
  let parsed_url
  try { parsed_url = new URL(url) } catch { fail('onebot.url', 'OneBot 地址不是有效的 URL') }
  if (parsed_url.protocol !== 'ws:' && parsed_url.protocol !== 'wss:') {
    fail('onebot.url', 'OneBot 地址必须以 ws:// 或 wss:// 开头')
  }
  const bot_uin = text_value(onebot.botUin, 'onebot.botUin', '机器人 QQ 号', { min: 1, max: 12 })
  if (!/^\d{5,12}$/.test(bot_uin)) fail('onebot.botUin', '机器人 QQ 号应为 5–12 位数字')

  const owners = id_list(access.owners, 'access.owners', '主人 QQ 号')
  const guests = id_list(access.guests, 'access.guests', '访客白名单')
  const groups = id_list(access.groups, 'access.groups', '群白名单')
  const trigger_names = trigger_list(access.triggerNames, 'access.triggerNames')
  const both = guests.find(item => owners.includes(item))
  if (both !== undefined) {
    fail('access.guests', `QQ 号“${both}”不能同时在管理员和访客名单中`)
  }

  const quiet_enabled = bool_value(quiet.enabled, 'quietHours.enabled', '免打扰开关')
  const quiet_start = clock_value(quiet.start, 'quietHours.start', '免打扰开始时间')
  const quiet_end = clock_value(quiet.end, 'quietHours.end', '免打扰结束时间')

  const chunk_chars = int_value(reply.chunkChars, 'reply.chunkChars', '单条字数上限', 100, 4000)
  const max_bubbles = int_value(reply.maxBubbles, 'reply.maxBubbles', '最大气泡数', 1, 20)
  const plain_markdown = bool_value(reply.plainMarkdown, 'reply.plainMarkdown', '纯文本转换')
  const turn_timeout_ms = int_value(reply.turnTimeoutMs, 'reply.turnTimeoutMs', '单轮收尾超时', 0, 3600000)

  const render_theme = text_value(render.theme, 'render.theme', '渲染主题')
  if (render_theme !== 'light' && render_theme !== 'dark' && render_theme !== 'system') fail('render.theme', '渲染主题只能是 light、dark 或 system')
  const render_width = int_value(render.width, 'render.width', '图片宽度', 480, 2400)
  const render_max_page_height = int_value(render.maxPageHeight, 'render.maxPageHeight', '每张最大高度', 400, 3000)
  const render_font_size = int_value(render.fontSize, 'render.fontSize', '正文字号', 16, 40)
  const render_paginate = bool_value(render.paginate, 'render.paginate', '按标题分页')
  const render_paginate_mode = text_value(render.paginateMode, 'render.paginateMode', '分页方式')
  if (render_paginate_mode !== 'strict' && render_paginate_mode !== 'pack_siblings') fail('render.paginateMode', '分页方式只能是 strict 或 pack_siblings')

  const group_awake_ms = int_value(wake.groupAwakeMs, 'wake.groupAwakeMs', '群聊醒着窗口', 0, 86400000)
  const group_trigger_ms = int_value(wake.groupTriggerMs, 'wake.groupTriggerMs', '群聊打包节拍', 1000, 3600000)
  const private_gap_ms = int_value(wake.privateGapMs, 'wake.privateGapMs', '私聊积攒时间', 1000, 3600000)
  const input_status_ttl_ms = int_value(wake.inputStatusTtlMs, 'wake.inputStatusTtlMs', '输入状态有效期', 1000, 600000)
  const sticker_hint_after = int_value(wake.stickerHintAfter, 'wake.stickerHintAfter', '表情提示阈值', 0, 100)
  const cooldown_ms = int_value(wake.cooldownMs, 'wake.cooldownMs', '事件冷却时间', 0, 3600000)
  const log_dedupe_ms = int_value(wake.logDedupeMs, 'wake.logDedupeMs', '日志去重时间', 0, 3600000)
  const wake_on = event_list(wake.on, 'wake.on', '唤醒事件')
  const wake_log = event_list(wake.log, 'wake.log', '记录事件')
  const sleep = is_plain(wake.sleep) ? wake.sleep : {}
  const sleep_enabled = bool_value(sleep.enabled, 'wake.sleep.enabled', '作息唤醒开关')
  const sleep_group = bool_value(sleep.group, 'wake.sleep.group', '群聊作息唤醒')
  const sleep_guests = bool_value(sleep.guests, 'wake.sleep.guests', '访客作息唤醒')
  const bed_before_minutes = int_value(sleep.bedBeforeMinutes, 'wake.sleep.bedBeforeMinutes', '睡前提前分钟', 0, 240)
  const wake_after_minutes = int_value(sleep.wakeAfterMinutes, 'wake.sleep.wakeAfterMinutes', '醒后延迟分钟', 0, 240)

  const random_enabled = bool_value(random.enabled, 'randomWake.enabled', '随机唤醒开关')
  const random_private = bool_value(random.private, 'randomWake.private', '私聊随机唤醒')
  const random_group = bool_value(random.group, 'randomWake.group', '群聊随机唤醒')
  const mean_minutes = int_value(random.meanMinutes, 'randomWake.meanMinutes', '平均间隔', 1, 10080)
  const min_minutes = int_value(random.minMinutes, 'randomWake.minMinutes', '最短间隔', 0, 10080)
  const max_minutes = int_value(random.maxMinutes, 'randomWake.maxMinutes', '最长间隔', 1, 10080)
  if (min_minutes > max_minutes) fail('randomWake.minMinutes', '最短间隔不能大于最长间隔')
  if (mean_minutes < min_minutes || mean_minutes > max_minutes) {
    fail('randomWake.meanMinutes', '平均间隔应落在最短与最长间隔之间')
  }
  const daily_max = int_value(random.dailyMax, 'randomWake.dailyMax', '每日上限', 0, 100)
  const tick_seconds = int_value(random.tickSeconds, 'randomWake.tickSeconds', '检查间隔', 5, 3600)

  const handover_enabled = bool_value(handover.enabled, 'handover.enabled', '自动交接开关')
  const handover_context_percent = int_value(handover.contextPercent, 'handover.contextPercent', '上下文交接阈值', 1, 100)
  const handover_package_mb = int_value(handover.packageMb, 'handover.packageMb', '请求体交接阈值', 1, 1024)

  const injection_time = bool_value(injection.time, 'promptInjection.time', '唤醒提示词时间标记')
  const injection_chat_type = bool_value(injection.chatType, 'promptInjection.chatType', '唤醒提示词聊天类型标记')
  const injection_identity = bool_value(injection.identity, 'promptInjection.identity', '唤醒提示词会话身份标记')

  const persona = text_value(input.persona, 'persona', '人设目录', { min: 1, max: 64 })
  if (/[\\/:*?"<>|]/.test(persona)) fail('persona', '人设目录不能包含 \\ / : * ? " < > |')
  const workspace_root = path_value(input.workspaceRoot, 'workspaceRoot', '工作区根目录')
  const personas_root = path_value(input.personasRoot, 'personasRoot', '人设根目录')
  const stickers_dir = path_value(input.stickers?.dir, 'stickers.dir', '表情目录')

  const embed_node = optional_text(embed.node, 'stickerEmbed.node', '向量脚本的 Node 路径')
  const embed_script = optional_text(embed.script, 'stickerEmbed.script', '向量脚本路径')
  if (/[<>|"?*]/.test(embed_node) || /[<>|"?*]/.test(embed_script)) {
    fail('stickerEmbed', '向量检索路径包含 Windows 路径不允许的字符')
  }

  const caption_enabled = bool_value(caption.enabled, 'caption.enabled', '表情描述开关')
  const caption_cwd = optional_text(caption.cwd, 'caption.cwd', '表情描述工作目录')
  if (/[<>|"?*]/.test(caption_cwd)) fail('caption.cwd', '表情描述工作目录包含 Windows 路径不允许的字符')
  const caption_batch = int_value(caption.batch, 'caption.batch', '每批描述数量', 1, 1000)
  const caption_gap_ms = int_value(caption.gapMs, 'caption.gapMs', '每批间隔', 0, 600000)

  return {
    onebot: { url, botUin: bot_uin },
    access: { owners, guests, groups, triggerNames: trigger_names },
    quietHours: { enabled: quiet_enabled, start: quiet_start, end: quiet_end },
    reply: { chunkChars: chunk_chars, maxBubbles: max_bubbles, plainMarkdown: plain_markdown, turnTimeoutMs: turn_timeout_ms },
    render: { theme: render_theme, width: render_width, maxPageHeight: render_max_page_height, fontSize: render_font_size, paginate: render_paginate, paginateMode: render_paginate_mode },
    wake: {
      groupAwakeMs: group_awake_ms,
      groupTriggerMs: group_trigger_ms,
      privateGapMs: private_gap_ms,
      inputStatusTtlMs: input_status_ttl_ms,
      stickerHintAfter: sticker_hint_after,
      cooldownMs: cooldown_ms,
      logDedupeMs: log_dedupe_ms,
      on: wake_on,
      log: wake_log,
      sleep: {
        enabled: sleep_enabled,
        group: sleep_group,
        guests: sleep_guests,
        bedBeforeMinutes: bed_before_minutes,
        wakeAfterMinutes: wake_after_minutes,
      },
    },
    randomWake: {
      enabled: random_enabled,
      private: random_private,
      group: random_group,
      meanMinutes: mean_minutes,
      minMinutes: min_minutes,
      maxMinutes: max_minutes,
      dailyMax: daily_max,
      tickSeconds: tick_seconds,
    },
    handover: {
      enabled: handover_enabled,
      contextPercent: handover_context_percent,
      packageMb: handover_package_mb,
    },
    promptInjection: {
      time: injection_time,
      chatType: injection_chat_type,
      identity: injection_identity,
    },
    persona,
    workspaceRoot: workspace_root,
    personasRoot: personas_root,
    stickers: { dir: stickers_dir },
    stickerEmbed: { node: embed_node, script: embed_script },
    caption: { enabled: caption_enabled, cwd: caption_cwd, batch: caption_batch, gapMs: caption_gap_ms },
  }
}

function merge_draft(current, incoming) {
  const source = is_plain(incoming) ? incoming : {}
  const pick = (key) => is_plain(source[key]) ? { ...current[key], ...source[key] } : { ...current[key] }
  const wake = pick('wake')
  if (is_plain(source.wake) && is_plain(source.wake.sleep)) {
    wake.sleep = { ...(is_plain(current.wake?.sleep) ? current.wake.sleep : {}), ...source.wake.sleep }
  }
  return {
    onebot: pick('onebot'),
    access: pick('access'),
    quietHours: pick('quietHours'),
    reply: pick('reply'),
    render: pick('render'),
    wake,
    randomWake: pick('randomWake'),
    handover: pick('handover'),
    promptInjection: pick('promptInjection'),
    persona: own(source, 'persona') ? source.persona : current.persona,
    workspaceRoot: own(source, 'workspaceRoot') ? source.workspaceRoot : current.workspaceRoot,
    personasRoot: own(source, 'personasRoot') ? source.personasRoot : current.personasRoot,
    stickers: pick('stickers'),
    stickerEmbed: pick('stickerEmbed'),
    caption: pick('caption'),
  }
}

function reload_subset(values) {
  return JSON.stringify({
    onebot: { url: values.onebot.url, botUin: values.onebot.botUin },
    stickers: values.stickers,
    stickerEmbed: values.stickerEmbed,
    caption: values.caption,
  })
}

function write_atomic(state_dir, raw) {
  fs.mkdirSync(state_dir, { recursive: true })
  const file = config_file(state_dir)
  const text = `${JSON.stringify(raw, null, 2)}\n`
  const temp = path.join(state_dir, `.config.${process.pid}.${Date.now()}.tmp`)
  try {
    fs.writeFileSync(temp, text, { encoding: 'utf8', mode: 0o600 })
    try {
      fs.copyFileSync(file, `${file}.bak`)
    } catch (error) {
      if (!error || error.code !== 'ENOENT') throw error
    }
    fs.renameSync(temp, file)
  } catch (error) {
    try { fs.unlinkSync(temp) } catch { /* temp already gone */ }
    throw new Config_error(`写入配置文件失败：${error?.message ?? '未知错误'}`)
  }
}

/** Validate and persist a draft. Unknown and inactive raw keys are preserved. */
export function save_config(state_dir, incoming, env = process.env) {
  if (!is_plain(incoming)) fail('', '提交的配置格式不正确')
  const old_raw = read_raw(state_dir)
  const before = normalize_config(state_dir, old_raw, env)
  const draft = merge_draft(before.values, incoming)
  const values = validate_values(draft)

  const draft_token = token_value(incoming.onebot && typeof incoming.onebot === 'object' ? incoming.onebot.token : '')
  const clear_token = incoming.clearToken === true
  if (clear_token && draft_token !== '') fail('onebot.token', '不能同时设置并清除 OneBot 令牌')

  const old_onebot = is_plain(old_raw.onebot) ? old_raw.onebot : {}
  const old_raw_token = old_onebot.token === undefined || old_onebot.token === null ? '' : String(old_onebot.token)
  let next_raw_token = old_raw_token
  if (clear_token) next_raw_token = ''
  else if (draft_token !== '') next_raw_token = draft_token

  const next_onebot = { ...old_onebot }
  if (next_raw_token === '') delete next_onebot.token
  else next_onebot.token = next_raw_token
  next_onebot.url = values.onebot.url
  next_onebot.botUin = values.onebot.botUin

  const old_reply = is_plain(old_raw.reply) ? old_raw.reply : {}
  const old_wake = is_plain(old_raw.wake) ? old_raw.wake : {}
  const old_stickers = is_plain(old_raw.stickers) ? old_raw.stickers : {}
  const old_caption = is_plain(old_raw.caption) ? old_raw.caption : {}
  const old_embed = is_plain(old_raw.stickerEmbed) ? old_raw.stickerEmbed : {}

  const next_onebot_raw = next_onebot
  let next_embed_raw = { ...old_embed }
  if (values.stickerEmbed.node === '') delete next_embed_raw.node
  else next_embed_raw.node = values.stickerEmbed.node
  if (values.stickerEmbed.script === '') delete next_embed_raw.script
  else next_embed_raw.script = values.stickerEmbed.script

  let next_caption_raw = {
    ...old_caption,
    enabled: values.caption.enabled,
    batch: values.caption.batch,
    gapMs: values.caption.gapMs,
  }
  if (values.caption.cwd === '') delete next_caption_raw.cwd
  else next_caption_raw.cwd = values.caption.cwd

  const next_raw = {
    ...old_raw,
    onebot: next_onebot_raw,
    access: { ...(is_plain(old_raw.access) ? old_raw.access : {}), ...values.access },
    quietHours: { ...(is_plain(old_raw.quietHours) ? old_raw.quietHours : {}), ...values.quietHours },
    reply: { ...old_reply, ...values.reply },
    render: { ...(is_plain(old_raw.render) ? old_raw.render : {}), ...values.render },
    // 旧版未读取的 wake.* 字段原样保留；wake.sleep 是当前生效配置。
    wake: {
      ...old_wake,
      ...values.wake,
      sleep: {
        ...(is_plain(old_wake.sleep) ? old_wake.sleep : {}),
        ...values.wake.sleep,
      },
    },
    randomWake: { ...(is_plain(old_raw.randomWake) ? old_raw.randomWake : {}), ...values.randomWake },
    handover: { ...(is_plain(old_raw.handover) ? old_raw.handover : {}), ...values.handover },
    promptInjection: { ...(is_plain(old_raw.promptInjection) ? old_raw.promptInjection : {}), ...values.promptInjection },
    persona: values.persona,
    workspaceRoot: values.workspaceRoot,
    personasRoot: values.personasRoot,
    stickers: { ...old_stickers, dir: values.stickers.dir },
    stickerEmbed: next_embed_raw,
    caption: next_caption_raw,
  }

  const after = normalize_config(state_dir, next_raw, env)
  const token_changed = next_raw_token !== old_raw_token
  const reload_required = token_changed || reload_subset(before.values) !== reload_subset(after.values)
  const hot_changed = JSON.stringify({ ...before.values, stickerEmbed: null, caption: null, onebot: null, stickers: null })
    !== JSON.stringify({ ...after.values, stickerEmbed: null, caption: null, onebot: null, stickers: null })

  write_atomic(state_dir, next_raw)
  const saved = read_config(state_dir, env)
  return {
    ...saved,
    saved: true,
    changed: { reload_required, hot_changed },
  }
}

/** 只改 OneBot 连接信息，其余配置原样保留。给内置运行时切换端点用。 */
export function apply_onebot_connection(state_dir, connection, env = process.env) {
  if (!is_plain(connection)) fail('', '提交的 OneBot 连接格式不正确')
  const onebot = {}
  if (own(connection, 'url')) onebot.url = connection.url
  if (own(connection, 'botUin')) onebot.botUin = connection.botUin
  if (typeof connection.token === 'string' && connection.token !== '') onebot.token = connection.token
  return save_config(state_dir, { onebot }, env)
}
