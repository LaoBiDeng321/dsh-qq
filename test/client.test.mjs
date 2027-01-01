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
  assert.equal(client.includes('className: "dsh_qq_action_row", onSubmit: add'), true)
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

test('QQ config uses one master and a role whitelist mapped onto access.owners and access.guests', () => {
  assert.match(client, /function owners_payload\(access\)/)
  assert.match(client, /function guests_payload\(access\)/)
  assert.match(client, /master: \(v\.access\.owners \|\| \[\]\)\[0\] \|\| ""/)
  assert.match(client, /\.\.\.\[\.\.\.\(v\.access\.owners \|\| \[\]\)\]\.slice\(1\)\.map\(qq => \(\{ qq: String\(qq\), role: "admin" \}\)\)/)
  assert.match(client, /\.\.\.\(v\.access\.guests \|\| \[\]\)\.map\(qq => \(\{ qq: String\(qq\), role: "guest" \}\)\)/)
  assert.match(client, /owners: owners_payload\(draft\.access\)/)
  assert.match(client, /guests: guests_payload\(draft\.access\)/)
  assert.match(client, /ariaLabel: "主人 QQ 号", onChange: patch_master/)
  assert.match(client, /"aria-label": "个人白名单 QQ 号"/)
  assert.match(client, /const role_select = \(current, ariaLabel, on_change\) =>/)
  assert.match(client, /\.dsh_qq_action_row\{display:flex;align-items:center;gap:8px/)
  assert.match(client, /h\("form", \{ className: "dsh_qq_action_row", onSubmit: add \},\s*role_select\(role, "个人白名单角色", set_role\),\s*h\("input", \{/)
  assert.match(client, /className: "dsh_qq_btn", disabled: !can_add, "aria-label": "添加个人白名单"/)
  assert.match(client, /function WhitelistField\(/)
  assert.match(client, /h\(WhitelistField, \{/)
  assert.match(client, /master: draft\.access\.master,/)
  assert.doesNotMatch(client, /value: draft\.access\.owners/)
  assert.doesNotMatch(client, /ariaLabel: "主人 QQ 号", mono: true/)
})

test('admin role in whitelist shows red warning and roles use a select', () => {
  assert.match(client, /const ADMIN_WARNING = "管理员可让当前 BOT 操作本机，请确认你信任此人。";/)
  assert.match(client, /const WHITELIST_ROLES = \[[\s\S]*?label: "访客"[\s\S]*?label: "管理员"/)
  assert.match(client, /item\.role === "admin" \? h\("div", \{ className: "dsh_qq_error", role: "alert" \}, ADMIN_WARNING\) : null/)
  assert.match(client, /role === "admin" \? h\("div", \{ className: "dsh_qq_error", role: "alert" \}, ADMIN_WARNING\) : null/)
  assert.match(client, /role_select\(item\.role, `\$\{item\.qq\} 的角色`, next_role => change_role\(index, next_role\)\)/)
  assert.match(client, /role_select\(role, "个人白名单角色", set_role\)/)
  assert.match(client, /can_add = trimmed !== "" && trimmed !== master_qq && !items\.some\(item => item\.qq === trimmed\)/)
})

test('QQ config keeps controls right aligned and list cards compact', () => {
  assert.match(client, /\.dsh_qq_control_end\{align-items:flex-end\}/)
  assert.match(client, /\.dsh_qq_theme_row\{display:flex;justify-content:flex-end/)
  assert.match(client, /\.dsh_qq_theme_opt,\.dsh_qq_segment\{flex:none;/)
  assert.match(client, /\.dsh_qq_theme_opt\{min-width:88px\}/)
  assert.match(client, /\.dsh_qq_cards\{[^}]*display:flex;flex-wrap:wrap/)
  assert.match(client, /\.dsh_qq_card\{[^}]*height:var\(--dsh_qq_control_height_compact\)/)
  assert.match(client, /\.dsh_qq_card_remove\{[^}]*width:var\(--dsh_qq_control_height_compact\)/)
  assert.match(client, /\.dsh_qq_card_remove \.dsh_qq_icon\{width:12px;height:12px\}/)
})

test('QQ config inputs with trailing actions use separate boxes while unit fields keep one shell', () => {
  assert.match(client, /\.dsh_qq_field\{display:flex;align-items:center;width:100%;height:var\(--dsh_qq_control_height\);[^}]*border:0\.5px solid var\(--dsh_qq_color_border_control\)[^}]*border-radius:var\(--dsh_qq_radius_control\)/)
  assert.match(client, /\.dsh_qq_input_bare\{flex:1;width:auto;min-width:0;height:100%;border:0;/)
  assert.match(client, /\.dsh_qq_action_row\{display:flex;align-items:center;gap:8px;min-width:0\}/)
  assert.equal(client.match(/className: "dsh_qq_action_row"/g).length, 4)
  assert.equal(client.includes('dsh_qq_field_btn'), false)
  assert.equal(client.includes('dsh_qq_list_form'), false)
  assert.equal(client.includes('dsh_qq_inline'), false)
  assert.equal(client.includes('dsh_qq_num'), false)
  assert.equal(client.includes('dsh_qq_input_row'), false)
  assert.match(client, /function NumberField[\s\S]*?h\("div", \{ className: `dsh_qq_field\$\{bad \? " dsh_qq_field_bad" : ""\}` \},[\s\S]*?bare: true/)
  assert.match(client, /label: "OneBot 令牌"[\s\S]*?h\("div", \{ className: "dsh_qq_action_row" \},[\s\S]*?bad: bad\("onebot\.token"\),[\s\S]*?className: "dsh_qq_btn"/)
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
  assert.match(client, /--dsh_qq_color_select_option:var\(--dsw-alias-bg-layer-2\)/)
  assert.match(client, /\.dsh_qq_select option\{background-color:var\(--dsh_qq_color_select_option\);color:var\(--dsh_qq_color_text\)\}/)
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
  assert.match(client, /\.dsh_qq_hero_title\{[^}]*font-size:var\(--dsh_qq_font_size_title\)/)
  assert.match(client, /`v\$\{plugin\.version\}`/)
  assert.match(client, /plugin\.description \? h\("p", \{ className: "dsh_qq_hero_desc" \}, plugin\.description\)/)
  assert.match(client, /\.dsh_qq_github\{display:inline-flex;align-items:center;justify-content:center;gap:var\(--dsh_qq_space_1\)[^}]*height:var\(--dsh_qq_control_height\)[^}]*border:0\.5px solid var\(--dsh_qq_color_border_outline\)/)
  assert.match(client, /\.dsh_qq_github \.dsh_qq_icon\{width:16px;height:16px\}/)
  assert.match(client, /"喜欢的话点个 Star 吧"/)
  assert.match(client, /function GithubIcon\(\)/)
  assert.match(client, /href: repository,[\s\S]*?target: "_blank",[\s\S]*?rel: "noopener noreferrer"/)
  assert.match(client, /h\(GithubIcon\),\s*h\("span", \{ className: "dsh_qq_star_hint" \}, "喜欢的话点个 Star 吧"\)/)
  assert.match(client, /h\(Hero, \{ plugin: data\.plugin \|\| \{\} \}\)/)
  assert.equal(client.includes(manifest.version), false)
})

test('QQ config follows the unified DSH design standard', () => {
  assert.match(client, /--dsh_qq_font_size_xs:12px;\s+--dsh_qq_font_size_sm:13px;\s+--dsh_qq_font_size_md:14px;\s+--dsh_qq_font_size_title:18px;/)
  assert.match(client, /--dsh_qq_line_height_xs:18px;\s+--dsh_qq_line_height_sm:20px;\s+--dsh_qq_line_height_md:22px;\s+--dsh_qq_line_height_title:28px;/)
  assert.match(client, /--dsh_qq_space_1:8px;\s+--dsh_qq_space_2:16px;\s+--dsh_qq_space_3:24px;\s+--dsh_qq_space_4:32px;/)
  assert.match(client, /--dsh_qq_radius_inline:var\(--dsw-radius-sm,8px\);\s+--dsh_qq_radius_control:var\(--dsw-radius-md,12px\);\s+--dsh_qq_radius_dialog:var\(--dsw-radius-lg,16px\);\s+--dsh_qq_radius_panel:var\(--dsw-radius-xl,20px\);/)
  assert.match(client, /--dsh_qq_color_focus:var\(--dsw-alias-state-business-primary\)/)
  assert.match(client, /--dsh_qq_color_panel_fill:var\(--dsw-alias-settings-card-fill,var\(--dsw-alias-bg-layer-2\)\)/)
  assert.match(client, /--dsh_qq_color_panel_stroke:var\(--dsw-alias-settings-card-stroke,var\(--dsw-alias-border-l4\)\)/)
  assert.equal(client.includes("gradient("), false)
  assert.equal(client.match(/box-shadow:/g).length, 1)
  assert.match(client, /\.dsh_qq_dialog\{[^}]*box-shadow:/)
  assert.equal(client.match(/font-size:\d+px/g), null)
  assert.match(client, /\.dsh_qq_panel\{[^}]*padding:0 var\(--dsh_qq_space_2\)[^}]*border:0\.5px solid var\(--dsh_qq_color_panel_stroke\)[^}]*border-radius:var\(--dsh_qq_radius_panel\)[^}]*background:var\(--dsh_qq_color_panel_fill\)/)
  assert.match(client, /const has_body = Array\.isArray\(children\) \? children\.some\(Boolean\) : Boolean\(children\);/)
  assert.match(client, /has_body \? h\("div", \{ className: "dsh_qq_panel" \}, children\) : null/)
  assert.match(client, /\.dsh_qq_group:first-child\{border-top:0\}/)
  assert.match(client, /@media\(prefers-reduced-motion:reduce\)\{\.dsh_qq_root \*\{transition:none !important\}\}/)
  assert.match(client, /--dsh_qq_focus_ring:2px solid var\(--dsh_qq_color_focus\)/)
  assert.match(client, /\.dsh_qq_input,\.dsh_qq_whitelist_select\{width:100%;height:var\(--dsh_qq_control_height\);border:0\.5px solid var\(--dsh_qq_color_border_control\)/)
  assert.match(client, /\.dsh_qq_btn_primary\{border-color:transparent;background:var\(--dsh_qq_color_primary_fill\);color:var\(--dsh_qq_color_on_primary\)\}/)
})

test('save notices render as the DSH top-center Toast instead of an inline banner', () => {
  assert.equal(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-primitives'), true)
  assert.match(client, /const \{ Toast, IconWarningOutlineRegular \} = require\("@deepseek-ai\/dsh-client-ui-primitives\/client"\)/)
  assert.match(client, /function show_notice\(kind, text\) \{\s*notice_seq\.current \+= 1;\s*set_notice\(\{ kind, text, seq: notice_seq\.current \}\);/)
  assert.match(client, /notice \? h\(Toast, \{\s*key: `notice-\$\{notice\.seq\}`,\s*text: notice\.text,\s*tone: notice\.kind === "warn" \? undefined : "success",[\s\S]*?onDone: \(\) => set_notice\(null\),\s*\}\) : null/)
  assert.doesNotMatch(client, /notice \? h\("div"/)
  assert.doesNotMatch(client, /dsh_qq_banner_success|dsh_qq_banner_warn/)
  for (const text of ['已保存，重启 DSH 后生效', '已保存，约 5 秒内生效', '"已保存"']) {
    assert.match(client, new RegExp(`show_notice\\([^)]*${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))
  }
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
  assert.match(client, /h\(Subsection, \{ title: "连接", meta: "内置 Napuketto", lead: true \}/)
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

test('连接设置内置 Napuketto：输入 QQ 号即可启动并显示二维码和日志', () => {
  assert.match(client, /const RUNTIME_API = "\/dsh-qq\/api\/runtime"/)
  assert.match(client, /function runtime_action\(kind\)/)
  assert.match(client, /setInterval\(refresh_runtime_status, 2000\)/)
  assert.match(client, /fetch\(`\$\{RUNTIME_API\}\/\$\{kind\}`/)
  assert.match(client, /body: JSON.stringify\(kind === "start" \? \{ botUin:/)
  assert.match(client, /if \(!\/\^\\d\{5,11\}\$\/\.test\(uin\)\)/)
  assert.match(client, /runtime\.qr\.updated_ms/)
  assert.match(client, /alt: "QQ 登录二维码"/)
  assert.match(client, /二维码读取失败，等待下一次刷新/)
  assert.match(client, /className: "dsh_qq_runtime_logs"/)
  assert.match(client, /查看日志/)
  assert.match(client, /手动配置 OneBot/)
  assert.match(client, /下载并启动/)
  assert.match(client, /首次启动会自动下载 Napuketto，无需手动安装/)
  assert.match(client, /title: "连接", meta: "内置 Napuketto", lead: true/)
})

test('底部保存栏固定在设置视窗底部，设置内容独立滚动', () => {
  const footer = client.match(/\.dsh_qq_footer\{[^}]*\}/)
  assert.ok(footer, '缺少底部保存栏样式')
  assert.doesNotMatch(footer[0], /position\s*:\s*(sticky|fixed|absolute)/)
  assert.match(footer[0], /display:flex/)
  assert.match(footer[0], /padding:var\(--dsh_qq_space_2\) 0/)

  const pinned_root = client.match(/\[data-shortcut-modal="settings"\] \.dsh_qq_root\.dsh_qq_pinned\{[^}]*\}/)
  assert.ok(pinned_root, '缺少固定的设置根节点样式')
  assert.match(pinned_root[0], /height:100%/)
  assert.match(pinned_root[0], /display:flex/)
  assert.match(pinned_root[0], /flex-direction:column/)
  assert.match(pinned_root[0], /overflow:hidden/)

  const host_options = client.match(/\[data-shortcut-modal="settings"\] :has\(> \.dsh_qq_root\.dsh_qq_pinned\)\{[^}]*\}/)
  assert.ok(host_options, '缺少设置内容区去内边距规则')
  assert.match(host_options[0], /padding-bottom:0 !important/)
  assert.match(host_options[0], /overflow:hidden !important/)

  const scroll = client.match(/\[data-shortcut-modal="settings"\] \.dsh_qq_root\.dsh_qq_pinned \.dsh_qq_scroll\{[^}]*\}/)
  assert.ok(scroll, '缺少设置内容滚动区样式')
  assert.match(scroll[0], /flex:1 1 auto/)
  assert.match(scroll[0], /min-height:0/)
  assert.match(scroll[0], /overflow-y:auto/)

  assert.match(client, /className: "dsh_qq_root dsh_qq_pinned"/)
  assert.match(client, /h\("div", \{ className: "dsh_qq_scroll" \},/)
})
