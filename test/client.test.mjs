import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const client = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
const manifest = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

test('bundled QQ config client uses the merged package id and API', () => {
  assert.match(client, /id: "dsh-qq"/)
  assert.match(client, /const API = "\/dsh-qq\/api\/config"/)
  assert.match(client, /"x-requested-with": "dsh-qq"/)
  assert.doesNotMatch(client, /dsh-qq-config/)
  assert.equal(manifest.dsh.client.platform, 'web')
  assert.equal(manifest.exports['./client'], './client.js')
  assert.equal(manifest.files.includes('client.js'), true)
})

test('QQ config page edits sleep wake and carries no legacy explanatory notes', () => {
  assert.match(client, /patch_sleep\("enabled"/)
  assert.match(client, /patch_sleep\("bedBeforeMinutes"/)
  assert.match(client, /patch_sleep\("wakeAfterMinutes"/)
  for (const phrase of ['没有实现', '不会生效', '不在此页提供', '当前版本不读取', '旧版鱼缸', '遗留的无效项', 'inactive_fields']) {
    assert.equal(client.includes(phrase), false, `unexpected explanatory phrase: ${phrase}`)
  }
})

test('QQ config list fields add cards on click and remove them with a cross button', () => {
  assert.match(client, /function ListField/)
  assert.equal(client.includes('className: `dsh_qq_field dsh_qq_list_form${error ? " dsh_qq_field_bad" : ""}`, onSubmit: add'), true)
  assert.match(client, /className: "dsh_qq_cards"/)
  assert.match(client, /className: "dsh_qq_card_remove"/)
  assert.match(client, /h\(CloseIcon\)/)
  assert.doesNotMatch(client, /dsh_qq_textarea/)
  assert.doesNotMatch(client, /split_list/)
  for (const field of ['whitelist', 'groups', 'triggerNames']) {
    assert.match(client, new RegExp(`value: draft\\.access\\.${field},`))
  }
  for (const field of ['on', 'log']) {
    assert.match(client, new RegExp(`value: draft\\.wake\\.${field},`))
  }
})

test('QQ config uses one master and a personal whitelist mapped onto access.owners', () => {
  assert.match(client, /function owners_payload\(access\)/)
  assert.match(client, /master: \(v\.access\.owners \|\| \[\]\)\[0\] \|\| ""/)
  assert.match(client, /whitelist: \[\.\.\.\(v\.access\.owners \|\| \[\]\)\]\.slice\(1\)/)
  assert.match(client, /owners: owners_payload\(draft\.access\)/)
  assert.match(client, /ariaLabel: "主人 QQ 号", onChange: patch_master/)
  assert.match(client, /ariaLabel: "个人白名单"/)
  assert.match(client, /exclude: draft\.access\.master\.trim\(\)/)
  assert.doesNotMatch(client, /value: draft\.access\.owners/)
  assert.doesNotMatch(client, /ariaLabel: "主人 QQ 号", mono: true/)
})

test('QQ config keeps controls right aligned and list cards compact', () => {
  assert.match(client, /\.dsh_qq_control_end\{align-items:flex-end\}/)
  assert.match(client, /\.dsh_qq_theme_row\{display:flex;justify-content:flex-end/)
  assert.match(client, /\.dsh_qq_theme_opt\{flex:none;/)
  assert.match(client, /\.dsh_qq_cards\{[^}]*display:flex;flex-wrap:wrap/)
  assert.match(client, /\.dsh_qq_card\{[^}]*height:24px/)
  assert.match(client, /\.dsh_qq_card_remove\{[^}]*width:24px/)
  assert.match(client, /\.dsh_qq_card_remove \.dsh_qq_icon\{width:12px;height:12px\}/)
})

test('QQ config inputs share one full-width field shell so both borders line up', () => {
  assert.match(client, /\.dsh_qq_field\{display:flex;align-items:center;width:100%;height:32px;[^}]*border:1px solid var\(--dsw-alias-border-l2\)/)
  assert.match(client, /\.dsh_qq_input_bare\{flex:1;width:auto;min-width:0;height:100%;border:0;/)
  assert.match(client, /\.dsh_qq_field_btn\{[^}]*padding:0 8px;/)
  assert.equal(client.includes('dsh_qq_inline'), false)
  assert.equal(client.includes('dsh_qq_num'), false)
  assert.equal(client.includes('dsh_qq_input_row'), false)
  assert.match(client, /function NumberField[\s\S]*?h\("div", \{ className: `dsh_qq_field\$\{bad \? " dsh_qq_field_bad" : ""\}` \},[\s\S]*?bare: true/)
  assert.match(client, /label: "OneBot 令牌"[\s\S]*?h\("div", \{ className: `dsh_qq_field\$\{bad\("onebot\.token"\) \? " dsh_qq_field_bad" : ""\}` \},[\s\S]*?className: "dsh_qq_field_btn"/)
  assert.match(client, /label: "开始时间"[\s\S]*?h\(Input, \{ type: "time"/)
})

test('QQ config shows millisecond-backed settings in seconds and converts them back on save', () => {
  assert.match(client, /function ms_to_s\(value\)/)
  assert.match(client, /function s_to_ms\(value\)/)
  assert.match(client, /function SecondsField\(\{ value, onChange, disabled, bad, ariaLabel, minMs, maxMs \}\)/)
  assert.match(client, /unit: "秒"/)
  assert.doesNotMatch(client, /毫秒/)
  const time_fields = [
    ['reply', 'turnTimeoutMs'],
    ['wake', 'groupAwakeMs'],
    ['wake', 'groupTriggerMs'],
    ['wake', 'privateGapMs'],
    ['wake', 'inputStatusTtlMs'],
    ['wake', 'cooldownMs'],
    ['wake', 'logDedupeMs'],
    ['caption', 'gapMs'],
  ]
  for (const [section, key] of time_fields) {
    assert.match(client, new RegExp(`h\\(SecondsField, \\{ value: draft\\.${section}\\.${key},`))
  }
})

test('QQ config picks wake and log events from engine-provided Chinese options', () => {
  assert.match(client, /function EventListField/)
  assert.match(client, /h\("select", \{/)
  assert.match(client, /const available = all\.filter\(option => option && option\.value && !items\.includes\(option\.value\)\)/)
  assert.match(client, /const label_of = \(item\) =>/)
  assert.match(client, /const event_options = Array\.isArray\(data\.event_options\) \? data\.event_options : \[\]/)
  assert.match(client, /h\(EventListField, \{ value: draft\.wake\.on,[\s\S]*?options: event_options, ariaLabel: "唤醒事件"/)
  assert.match(client, /h\(EventListField, \{ value: draft\.wake\.log,[\s\S]*?options: event_options, ariaLabel: "记录事件"/)
  assert.doesNotMatch(client, /例如 message\/(?:private|group)/)
  for (const key of ['group_increase', 'notify/poke', 'request/friend']) {
    assert.equal(client.includes(key), false, `event key should come from the API, not client code: ${key}`)
  }
})

test('QQ config event select keeps readable colors in light and dark themes', () => {
  assert.match(client, /\.dsh_qq_select\{color-scheme:light;cursor:pointer\}/)
  assert.match(client, /\.dsh_qq_select option\{background-color:var\(--dsw-alias-bg-base\);color:var\(--dsw-alias-label-primary\)\}/)
  assert.match(client, /:is\(body,html\)\[data-ds-dark-theme\] \.dsh_qq_select\{color-scheme:dark\}/)
})

test('QQ config keeps the pagination toggle for long image rendering', () => {
  assert.match(client, /h\(Row, \{ label: "分页", error: field_hint\("render\.paginate"\), end: true \}/)
  assert.match(client, /h\(Switch, \{ checked: draft\.render\.paginate !== false, label: "分页", onChange: value => patch\("render", "paginate", value\) \}\)/)
  assert.match(client, /label: "分页方式"/)
  assert.match(client, /value: draft\.render\.paginateMode === "pack_siblings" \? "pack_siblings" : "strict"/)
  assert.match(client, /h\("option", \{ value: "strict" \}, "严格原子"\)/)
  assert.match(client, /h\("option", \{ value: "pack_siblings" \}, "紧凑拼页"\)/)
})

test('QQ config offers a system-following render theme', () => {
  assert.match(client, /\{ value: "system", label: "跟随系统" \}/)
  assert.match(client, /if \(name === "system"\)[\s\S]*?h\("rect"/)
})

test('QQ config shows the plugin header with version, description and GitHub link', () => {
  assert.match(client, /function Hero\(\{ plugin \}\)/)
  assert.match(client, /h\("header", \{ className: "dsh_qq_hero" \}/)
  assert.match(client, /h\("h2", \{ className: "dsh_qq_hero_title" \}, plugin\.name \|\| "dsh-qq"\)/)
  assert.match(client, /\.dsh_qq_hero_title\{[^}]*font-size:24px/)
  assert.match(client, /`v\$\{plugin\.version\}`/)
  assert.match(client, /plugin\.description \? h\("p", \{ className: "dsh_qq_hero_desc" \}, plugin\.description\)/)
  assert.match(client, /\.dsh_qq_github\{[^}]*flex-direction:column[^}]*gap:8px[^}]*width:112px[^}]*padding:16px[^}]*border:1px solid/)
  assert.match(client, /\.dsh_qq_github \.dsh_qq_icon\{width:24px;height:24px\}/)
  assert.match(client, /"喜欢的话点个 Star 吧"/)
  assert.match(client, /function GithubIcon\(\)/)
  assert.match(client, /href: repository,[\s\S]*?target: "_blank",[\s\S]*?rel: "noopener noreferrer"/)
  assert.match(client, /h\(GithubIcon\),\s*h\("span", \{ className: "dsh_qq_star_hint" \}, "喜欢的话点个 Star 吧"\)/)
  assert.match(client, /h\(Hero, \{ plugin: data\.plugin \|\| \{\} \}\)/)
  assert.equal(client.includes(manifest.version), false)
})

test('QQ config exposes prompt injection switches under advanced wake message info', () => {
  assert.match(client, /promptInjection: \{ \.\.\.v\.promptInjection \}/)
  assert.match(client, /title: "高级",/)
  assert.match(client, /"aria-expanded": advanced_open,/)
  assert.match(client, /title: "唤醒消息附带信息"/)
  for (const [key, label] of [['time', '时间标记'], ['chatType', '聊天类型'], ['identity', '会话身份']]) {
    assert.match(client, new RegExp(`label: "${label}", error: field_hint\\("promptInjection\\.${key}"\\)`))
    assert.match(client, new RegExp(`checked: draft\\.promptInjection\\.${key},[\\s\\S]*?patch\\("promptInjection", "${key}", value\\)`))
  }
})

test('QQ config groups settings by user intent with advanced tuning collapsed at the end', () => {
  const sections = [...client.matchAll(/h\(Section, \{ title: "([^"]+)"/g)].map(match => match[1])
  assert.deepEqual(sections, ['连接与访问', '回复与图片', '主动行为', '人设与上下文', '表情'])
  assert.match(client, /h\(Subsection, \{ title: "连接", meta: "需重启", lead: true \}/)
  assert.match(client, /h\(Subsection, \{ title: "身份与访问控制" \}/)
  assert.match(client, /h\(Subsection, \{ title: "长回复图片", meta: "使用 Markdown 时生效" \}/)
  assert.match(client, /title: "免打扰", lead: true/)
  assert.match(client, /title: "睡前与醒后"/)
  assert.match(client, /title: "随机唤醒"/)
  assert.match(client, /title: "事件唤醒"/)
  assert.match(client, /title: "人设与工作区", lead: true/)
  assert.match(client, /title: "自动交接"/)
  assert.match(client, /title: "表情资源"/)
  assert.match(client, /title: "表情描述"/)
  assert.match(client, /title: "唤醒节奏", lead: true/)
  assert.match(client, /title: "等待与检查"/)
  assert.match(client, /wait_checks_visible \? h\(Subsection, \{ title: "等待与检查" \}/)
  assert.match(client, /role: "radiogroup", "aria-label": "回复格式"/)
  assert.match(client, /"aria-checked": draft\.reply\.plainMarkdown !== false,[\s\S]*?"纯文本"/)
  assert.match(client, /"aria-checked": draft\.reply\.plainMarkdown === false,[\s\S]*?"Markdown"/)
  assert.match(client, /const markdown_mode = draft\.reply\.plainMarkdown === false/)
  assert.match(client, /advanced_open \? h\("div", \{ id: "dsh_qq_advanced"/)
  assert.match(client, /if \(is_advanced_field\(failed_field\)\) set_advanced_open\(true\)/)
  assert.match(client, /ariaLabel: "群聊唤醒词"/)
  assert.equal(client.includes('title: "连接与身份"'), false)
  assert.equal(client.includes('title: "提示词注入"'), false)
})
