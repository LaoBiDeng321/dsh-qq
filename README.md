# dsh-qq

[![Version](https://img.shields.io/badge/version-0.1.39-blue?style=flat-square)](package.json)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![OneBot](https://img.shields.io/badge/OneBot-v11-00A8E8?style=flat-square)](https://onebot.dev)
[![QQ](https://img.shields.io/badge/IM-QQ-12B7F5?style=flat-square&logo=tencentqq&logoColor=white)](https://qq.com)
[![DSH](https://img.shields.io/badge/DSH-plugin-6B5BFF?style=flat-square)](https://github.com/deepseek-ai)
[![DSH Market](https://img.shields.io/badge/DSH%20Market-listed-6B5BFF?style=flat-square)](https://awesome-dsh-plugin.com/p/LaoBiDeng321/dsh-qq/)
[![GitHub](https://img.shields.io/badge/GitHub-LaoBiDeng321%2Fdsh--qq-181717?style=flat-square&logo=github&logoColor=white)](https://github.com/LaoBiDeng321/dsh-qq)
[![License: MITNC-1.1](https://img.shields.io/badge/License-MITNC--1.1-red.svg)](LICENSE)

`dsh-qq` 是一个高度自定义、极简主义的 DeepSeek Harness（DSH）QQ 通道插件。它通过 OneBot v11 正向 WebSocket 连接 QQ 机器人账号，把每个私聊或群聊映射到独立的 DSH 原生会话，让宿主里的助手直接在 QQ 中收发消息、读写工作区、处理文件与表情，并参与群聊互动。设置页内置 Napuketto 一键连接：填写机器人 QQ 号并扫码登录即可，不需要单独部署 QQ 运行时；原有 SnowLuma、NapCat 手动 OneBot 连接继续可用。

## 它做什么

- **会话桥接**：私聊和群聊各自维护独立会话，支持白名单、角色权限（管理员 / 访客）与群聊触发词。
- **角色权限**：管理员私聊可操作本机（文件、命令、联网、子代理等）；访客私聊与所有群聊只能聊天、发表情、撤回、戳一戳与联网，不能读写本机文件或执行命令。
- **消息收发**：文本、回复引用、@ 昵称解析、入站缓冲与分段发送。
- **长回复与块级 Markdown 渲染图片**：原始分行分块数超过 `reply.maxBubbles` 的工作型回复，或带明显列表、表格、围栏代码块的回复，用 markdown-it + 本机 Chrome / Edge 无头模式渲染成 PNG 发送，中文大字、按块分页，避免 QQ 把长图压糊。
- **富文本消息**：解析 JSON、XML、Ark、Markdown 卡片、合并转发、戳一戳、撤回等事件。
- **文件收发**：发送本地文件；捕获入站文件、按文件头识别类型并落到本地收件目录。
- **表情系统**：QQ 原生表情目录与收发映射；收藏表情的检索、入库、删除和随机发送。
- **主动行为**：`schedule_wake` 定时唤醒；随机静默唤醒会在空闲后自主醒来，先整理笔记，再挑话题聊天；睡前与醒后按 `quietHours` 的起止时间道晚安和问早。所有主动唤醒提示词（定时、随机、作息、自动交接、调试唤醒）统一在开头带本机时间与场景抬头，格式 `[yyyy:mm:dd,hh:mm:ss][群聊|私聊][QQ号｜名称]`，由 `lib/chat/chat_header.mjs` 生成。
- **会话人格**：按 DSH profile 中的人设与工作区运行，保留每个聊天的上下文和记忆文件。

## 依赖

- [DeepSeek Harness](https://github.com/deepseek-ai) 桌面版或宿主环境
- 内置模式：[Napuketto](https://github.com/NapukettoDev/Napuketto)（首次启动时由插件自动下载，支持 Windows 与 Linux；复用 DSH 自带的 Node 与 pnpm）
- 手动模式：[OneBot v11](https://onebot.dev) 实现（如 SnowLuma、NapCat 等），启用正向 WebSocket，并提供媒体上传能力
- [Node.js](https://nodejs.org) >= 20（项目依赖见 [package.json](package.json)）

## 仓库结构

```text
dsh-qq/
├─ index.js                 # 插件入口、事件处理、消息投递与工具装配
├─ client.js                # DSH 设置页「QQ 配置」客户端
├─ cordis.patch.yml         # DSH bundle 注入配置，并注册管理员 / 访客两个 QQ Agent 预设
├─ package.json
├─ README.md
├─ .gitignore
├─ docs/
│  └─ design_style.md       # 设置页设计规范（token、字体、间距与组件规格）
├─ lib/
│  ├─ log.mjs               # 公共日志
│  ├─ config/               # 配置读取、热重载与配置页同源接口
│  ├─ chat/                 # 会话桥接、消息规则、缓冲、出站与人设
│  ├─ qq/                   # OneBot 连接、入站文件、卡片、表情与媒体
│  ├─ render/               # Markdown 渲染、分页、主题与浏览器 CDP
│  ├─ runtime/              # 内置 Napuketto 运行时：下载、配置、启停、二维码与日志
│  └─ wake/                 # 事件分流、定时/随机/睡前唤醒
├─ scripts/
│  └─ build_faces.mjs       # 生成 QQ 表情目录（维护用）
└─ test/
   ├─ chunks.test.mjs
   ├─ config.test.mjs
   ├─ events_cards.test.mjs
   ├─ faces.test.mjs
   ├─ inbox.test.mjs
   ├─ input-status.test.mjs
   ├─ napuketto-runtime.test.mjs
   ├─ onebot.test.mjs
   ├─ random-wake.test.mjs
   ├─ render.test.mjs
   ├─ runtime-api.test.mjs
   ├─ schedule.test.mjs
   ├─ sleep-wake.test.mjs
   └─ workspace-config.test.mjs
```

## 安装

`dsh-qq` 已收录进 DSH 插件市场（社区精选列表 [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)），可以直接从市场安装，也可以从 GitHub 仓库源码安装。

### 从插件市场安装

在 DSH 中打开 **插件 → 插件市场**（旧版本在 **设置 → 插件市场**），搜索 `dsh-qq`，打开详情点「安装」。市场页面：[LaoBiDeng321/dsh-qq](https://awesome-dsh-plugin.com/p/LaoBiDeng321/dsh-qq/)。

市场会读取仓库里的 `package.json` 与 README 展示版本和说明，并对插件做静态扫描、列出它能做什么（读写本机文件、联网、调用模型、运行命令等）。收录不等于背书，安装前请留意这些标签。

### 从 GitHub 源安装

`dsh-qq` 也可以直接从 GitHub 仓库安装，由 DSH 的插件管理器拉取源码并安装依赖。

```bash
dsh plugin --profile <profile> add github:LaoBiDeng321/dsh-qq
```

DSH 桌面版也可以在 **插件 → 添加插件** 中填入仓库地址 `github:LaoBiDeng321/dsh-qq`，安装后在插件页启用。

### QQ Agent 预设

`dsh-qq` 的 `cordis.patch.yml` 已内置两个 QQ 会话专用的 Agent 预设，按房间角色自动挂载，**不再需要安装外部配套预设**（旧的 `dsh-qq-chat-preset` / `qq-chat` 包可以移除）：

- `qq-chat`（管理员）：接近 DSH 桌面 standard 能力，文件读写与搜索、PowerShell、后台任务、技能、目标、子代理、待办、联网、文档交付、上下文压缩；插件工具走原生直连，不挂 PTC 工具链。管理员私聊沿用旧会话 ID，历史记录不断。
- `qq-chat-guest`（访客）：只有文字聊天、收藏区表情发送、撤回、戳一戳、联网与上下文压缩；不挂任何文件、搜索、shell、子代理、文档、`present`、定时唤醒、交接以及能从本机读文件的工具。

权限随角色变化：管理员用 `danger-full-access`，访客用 `read-only` 兜底，审批策略保持 `never`；角色或名单变化后，新消息会按新角色挂载对应的预设与会话命名空间。

### 更新已安装的插件

从插件市场安装的，在 **插件市场 → 已安装** 里找到 `dsh-qq` 点「更新」即可，市场会比较锁定提交与仓库最新提交并一键升级。

用命令行从 GitHub 源安装的，DSH profile 通过 pnpm 拉取仓库，锁文件 `pnpm-lock.yaml` 记录实际使用的提交；仓库目录里的改动不会自动同步到 profile。

更新到默认分支的最新提交：

```bash
dsh plugin --profile <profile> update dsh-qq
```

也可以进入 `$DSH_HOME/profiles/<profile>` 目录执行：

```bash
pnpm update dsh-qq
```

需要固定版本时，在 profile 的 `package.json` 中写明提交号，再执行上面的更新命令：

```json
"dsh-qq": "github:LaoBiDeng321/dsh-qq#<commit>"
```

固定提交后不会自动跟随默认分支；之后更新时先把 `<commit>` 换成新的提交号，再执行更新命令。

不要手工复制文件到 `node_modules/dsh-qq`，也不要手改 `pnpm-lock.yaml`。手动覆盖文件不会更新锁文件，之后安装或更新其他插件时，pnpm 可能把顶层文件还原成锁定的旧提交，却保留新版 `lib/` 目录，导致插件 import 失败、启动日志中没有 `plugin: 启动`，QQ 消息也就不会被处理。

更新后需要重启 DSH，并在 `stateDir/logs/` 中确认出现 `plugin: 启动` 和 `onebot: connected`；如果缺少这两行，先检查 profile 中安装的 `index.js` 能否正常导入。

## 初次使用

第一次安装时，本机通常还没有状态目录、工作区和人设目录。

下面这些默认路径都以 `$DSH_HOME` 为根；**Windows 普通用户视角**下，`$DSH_HOME` 默认是 `%USERPROFILE%\.dsh`（例如 `C:\Users\你的用户名\.dsh`，是隐藏文件夹），macOS / Linux 下是 `~/.dsh`。所以不配置任何路径时，文件实际会生成在：

- 状态目录：`%USERPROFILE%\.dsh\dsh-qq\`，日志在 `%USERPROFILE%\.dsh\dsh-qq\logs\`
- 聊天工作区：`%USERPROFILE%\.dsh\qq-hosts\<人设>\<private 或 group>-<QQ号>\`，例如 `%USERPROFILE%\.dsh\qq-hosts\fish\private-10001\`
- 表情目录：`%USERPROFILE%\.dsh\qq-stickers\`（内含 `emojis\` 与 `inbox\`）
- 人设目录：`%USERPROFILE%\.dsh\personas\<人设>\`（不会自动创建；自定义人设时手动建 `instruction\behavior.txt`）

如果设置了 `DSH_HOME` 环境变量，或者配置了 `stateDir` / `workspaceRoot` / `personasRoot` / `stickers.dir`，则以对应配置的路径为准。创建时机：状态目录（含 `logs\`）和表情目录在插件启动时创建；聊天工作区在第一次收到该聊天的消息时创建；人设目录和 `notes.md` 不会自动创建。

按下面的顺序处理即可：

1. **配置 OneBot 与访问名单**：打开 **设置 → QQ 配置 → 连接**，填写机器人 QQ 号后点「下载并启动」，首次会自动下载 Napuketto 并显示扫码二维码；也可以展开「手动配置 OneBot」填写地址、QQ 号和令牌，或直接编辑 `stateDir/config.json`。同时至少填写 `access.owners`（管理员）/ `access.guests`（访客）/ `access.groups`（群）白名单，否则插件不会响应任何聊天。修改配置文件后会在几秒内自动重载。
2. **状态目录**：默认是 `$DSH_HOME/dsh-qq`（可用 `stateDir` 覆盖），首次启动会自动创建，日志位于 `stateDir/logs/`。
3. **聊天工作区**：默认是 `$DSH_HOME/qq-hosts/<人设>/<类型>-<QQ号>/`（可用 `workspaceRoot` 覆盖）。第一条消息到来时会自动创建，并写入一份 `AGENTS.md` 说明；不需要自己准备文件夹。`notes.md` 也不用预先创建——让助手记东西时会自己写入，Markdown 或纯文本内容都行。需要单独调某个聊天的行为时，可在工作区根目录放一个 `dsh-qq.json`，见下一节。
4. **人设目录**：默认是 `$DSH_HOME/personas/<人设>/`（可用 `personasRoot` 覆盖）。首次使用没有这个目录是正常的，插件不会替你生成人设；没有时使用宿主默认人设。要自定义人设时，创建 `personas/<人设>/instruction/behavior.txt` 写人设正文（支持 `{{master}}`、`{{masterName}}`、`{{self}}` 占位符），可选创建 `persona.json` 配置技能；目录名要与 `config.json` 的 `persona` 一致。
5. **表情目录**：默认是 `$DSH_HOME/qq-stickers/`（可用 `stickers.dir` 覆盖），启动时会自动创建 `emojis/`（收藏表情）和 `inbox/`（收到的未打标图片）。

一个可以直接复制修改的最小 `stateDir/config.json`：

```json
{
  "onebot": { "url": "ws://127.0.0.1:3001/", "botUin": 10002, "token": "" },
  "access": { "owners": ["10001"], "guests": ["10002"], "groups": ["20001"], "triggerNames": ["小助手"] }
}
```

启动后可以看 `stateDir/logs/` 里的日志确认加载情况：出现 `plugin: 启动`、`onebot: connected` 就说明插件已经起来了；如果日志里没有收到消息，优先检查白名单、群聊触发词和免打扰时段。

### 配置 OneBot 连接

#### 内置 Napuketto 一键连接

设置页「连接」最上方是内置 Napuketto 面板，只需填写机器人 QQ 号：

- 点「下载并启动」后，插件复用 DSH 自带的 Node 与 pnpm，从 npm 官方源安装 `@napuketto/cli@1.0.1`，自动生成单账号、仅监听 `127.0.0.1` 的配置并启动。首次启动会下载 Napuketto，请保持网络可用。
- 运行时文件位于 `stateDir/napuketto/`：`app/` 是下载的 CLI，`data/` 是 Napuketto 数据与日志，`napuketto.toml` 和 `endpoint.json` 由插件管理。访问令牌由插件随机生成，只保存在本机。
- 默认从 `3001` 起选择空闲端口；如果 `3001` 已被 SnowLuma 或 NapCat 占用，会自动顺延，避免抢端口。连接成功后 OneBot 地址、QQ 号与令牌会写入插件配置并热重连，无需重启 DSH。
- 启动后设置页会自动刷新二维码（保存在 `data/<QQ号>/cache/qr/qrcode.png`）和运行日志；登录成功且 OneBot 已连上时状态变为「在线」。点「停止」会结束该 Napuketto 实例；插件卸载或 DSH 退出时也会停掉由本插件托管的实例。
- Napuketto 当前没有 `send_poke` 动作，戳一戳会收到明确的能力提示，不会落入超时；发送本地文件时插件会把默认媒体目录（状态目录、QQ 工作区、表情、用户目录、临时目录、工作目录，以及 Windows 存在的盘符根）交给 Napuketto。

仍在使用 SnowLuma、NapCat 或远程 OneBot 的，展开「手动配置 OneBot」即可继续填写原有连接信息：

```yaml
- insert:
    - id: dsh-qq
      name: dsh-qq
      config:
        onebot:
          url: ws://127.0.0.1:3001/
```

`cordis.patch.yml` 的 `dsh.bundle.patch` 入口会随插件一起加载；个性化配置放在状态目录的 `config.json` 中，示例见下一节。

### 状态目录

每个部署实例的状态放在 `stateDir` 中，其中包含 `config.json`、收件目录、消息缓冲状态、随机唤醒状态和作息唤醒状态；使用内置运行时还会有 `napuketto/` 子目录。默认路径是 `$DSH_HOME/dsh-qq`；也可以通过插件配置的 `stateDir` 或环境变量 `DSH_QQ_STATE_DIR` 指定。状态目录已写入 `.gitignore`。

## 配置

`stateDir/config.json` 示例：

```json
{
  "onebot": { "url": "ws://127.0.0.1:3001/", "botUin": 10002, "token": "" },
  "access": {
    "owners": ["10001"],
    "guests": ["10002"],
    "groups": ["20001"],
    "triggerNames": ["小助手", "assistant"]
  },
  "quietHours": { "enabled": true, "start": "02:00", "end": "07:00" },
  "wake": {
    "sleep": { "enabled": true, "bedBeforeMinutes": 5, "wakeAfterMinutes": 1 }
  },
  "reply": { "chunkChars": 1200, "maxBubbles": 5, "plainMarkdown": true, "turnTimeoutMs": 0 },
  "render": { "theme": "light", "width": 820, "maxPageHeight": 1100, "fontSize": 24, "paginate": true, "paginateMode": "strict" },
  "randomWake": {
    "enabled": true,
    "private": true,
    "group": false,
    "meanMinutes": 300,
    "minMinutes": 120,
    "maxMinutes": 480,
    "dailyMax": 2,
    "tickSeconds": 60
  },
  "handover": { "enabled": true, "contextPercent": 70, "packageMb": 7 },
  "promptInjection": { "time": true, "chatType": true, "identity": true }
}
```

常用字段：

- `onebot.token`：OneBot 访问令牌。留空时，插件会尝试从状态目录上一级的 `snowluma-runtime/config/onebot_<botUin>.json` 读取对应端口的 `accessToken`；使用其他 OneBot 实现时直接填写。
- `access.owners` / `access.guests` / `access.groups`：`owners` 是管理员私聊 QQ 号（第 1 位是主人，`{{master}}` 取它）；`guests` 是访客私聊 QQ 号；`groups` 是允许响应的群号；`triggerNames` 是群聊唤醒词。群聊里所有人一律按访客处理，即使该 QQ 在管理员名单里，也必须私聊 BOT 才能使用本机能力。两个私聊名单都是 5–12 位数字、各自最多 500 个，同一个 QQ 不能同时出现在两份名单里。
- `quietHours`：免打扰时段，期间只积攒「醒着时也能唤醒」的消息（私聊全部积攒；群聊须命中 @ 或触发名，其余消息直接丢弃），等免打扰结束后的唤醒一起处理；`wake.sleep` 的睡前与醒后开口也跟随这个时段的开始和结束时间。
- `wake.sleep`：`enabled` 总开关；`bedBeforeMinutes` 在睡眠开始前多少分钟道晚安，`wakeAfterMinutes` 在醒后多少分钟问早，范围均为 `0`–`240`；`group` 控制是否对群聊生效，`guests` 控制是否对访客私聊生效，两者默认都开启，加上管理员私聊即默认对所有人生效。随机唤醒与作息唤醒（含免打扰积压的起床处理）按同样的范围生效。状态保存在 `stateDir/sleep-wakes.json`，每次开口只发一次，OneBot 重连后只补发 10 分钟内刚过点的开口。
- `wake.privateGapMs` / `wake.inputStatusTtlMs`：私聊消息积攒时间，默认 `15000` 毫秒。SnowLuma 推送“对方正在输入/讲话”（`notify/input_status`）时，积攒计时会往后推：每次输入状态把忙碌期续到 `inputStatusTtlMs`（默认 `10000` 毫秒），这段时间内没有新状态就当作对方停手，再重新计满 `privateGapMs` 才把这批消息发给模型；对方发来新消息时旧的输入状态立刻作废，从新消息起重新计时。对管理员与访客私聊都生效，群聊不受影响。
- `reply`：单条消息长度、最大气泡数、是否把 Markdown 回复转换成适合 QQ 的纯文本。原始文本按行分块后超过 `maxBubbles` 条，或回复含明显有序/无序列表、表格、围栏代码块时（不论分块数多少），按「长回复渲染图片」处理；若渲染不可用或失败，则把全部内容合并成文字发送（合并后过长再按安全长度切分），不再截断丢弃。`turnTimeoutMs` 是单轮收尾超时（毫秒），默认 `0` 表示关闭，设置正数后才在超过该时间未收到 `turn/end` 时中止等待。
- `render`：长回复渲染图片的主题与排版。`theme` 是配色预设，`light`（浅色白底）、`dark`（深色黑底）或 `system`（跟随系统，每次截图时按系统深浅色解析为实际浅色或深色）；`width` 是图片宽度像素（`480`–`2400`）；`maxPageHeight` 是每张图最大高度像素（`400`–`3000`），已包含每张成品图四周的主题色留白（每边 `32px`）；`fontSize` 是正文字号像素（`16`–`40`）。`paginate` 是分页开关，默认 `true`；`paginateMode` 是分页方式，默认 `strict`（严格原子，完整子树独占页面），`pack_siblings`（紧凑拼页）允许把同一父节点下完整的兄弟子树和尾页按顺序装箱，减少空白和图片数量。关闭 `paginate` 时整篇渲染成一张长图；这些字段同样可写进工作区 `dsh-qq.json` 只让某个聊天覆盖。也出现在 DSH 插件设置面板的「回复与图片」区（回复格式选为 Markdown 时显示），保存后热加载生效。
- `randomWake`：随机静默唤醒参数，详见下文。
- `handover`：自动交接参数。一轮正常回复结束后，若上下文占用超过 `contextPercent`（默认 `70`%），或这一轮里真正发给模型接口的最大请求体字节数超过 `packageMb`（默认 `7` MiB，按 UTF-8 编码后的 body 字节数计算，不是会话文件大小），插件会在本轮结束后唤醒旧窗口最后整理一次 `notes.md` 并调用 `qq_handover` 工具提交交接正文（工具不可用时写工作区 `handover.md`）；随后归档旧窗口，用新的会话 ID 在同一工作区开新窗口，把交接正文与交接期间用户发来的消息作为初始提示词发给它。交接期间的新消息先攒着，等新窗口建立后一起发送。默认上下文阈值取 `70`% 是因为有一部分上下文不参与上下文压缩，需要提前预留余量；默认请求体阈值取 `7` MiB 则比 `8` MiB 的本地硬上限低 `1` MiB，留出缓冲。`enabled` 为 `false` 时关闭。
- `promptInjection`：所有唤醒提示词统一抬头的组成开关，默认全部开启。`time` 控制时间标记 `[yyyy:mm:dd,hh:mm:ss]`，`chatType` 控制聊天类型 `[群聊]` 或 `[私聊]`，`identity` 控制会话身份 `[QQ号｜昵称]` 或 `[群号｜群名]`。关闭某一项后对应片段不再注入；三项全关时提示词不带抬头。该项也支持工作区级覆盖，并在设置页「高级 → 唤醒消息附带信息」中配置。
- `persona`、`workspaceRoot`、`personasRoot`、`stickers.dir`：按需覆盖默认的人设、工作区和表情目录。
- `stickerEmbed`：配置 `node` 与 `script` 后启用表情向量检索；使用默认配置时采用关键词检索。
- `caption`：设置 `enabled: true` 后批量生成表情描述，可配置 `cwd`、`batch`、`gapMs`。

### 工作区级配置覆盖

每个聊天工作区根目录可以放一份可选的 `dsh-qq.json`，只覆盖这个聊天自己的行为配置；文件不存在或没写的字段自动沿用公共的 `stateDir/config.json`，类似 skill 的工作区本地覆盖。

```json
{
  "quietHours": { "enabled": false },
  "reply": { "chunkChars": 600, "maxBubbles": 3 },
  "render": { "theme": "dark", "fontSize": 28, "paginate": false },
  "wake": { "groupTriggerMs": 30000, "sleep": { "enabled": false } },
  "randomWake": { "enabled": false }
}
```

- 可覆盖的配置段：`access`、`quietHours`、`delays`、`context`、`reply`、`render`、`wake`、`randomWake`、`handover`、`promptInjection`；对象字段按层合并，数组字段整体替换，未写字段沿用公共值。
- `onebot`、`persona`、`workspaceRoot`、`personasRoot`、`stickers` 等连接与路径配置保持全局，不随工作区变化。
- 修改后下一轮消息/唤醒立即生效；工作区没有 `dsh-qq.json` 时不产生额外配置影响。

### 长回复渲染图片

QQ 普通气泡不渲染 Markdown，而把一大段 `#`、表格、代码块原样发出去又难读。模型回复在发送前先按行分块（`splitLines`，宽度 `reply.chunkChars`）：

- `reply.plainMarkdown`（默认 `true`）是总开关：开启时所有文字回复都洗成纯文本再按气泡发，长回复图片整块不生效。
- 关闭 `reply.plainMarkdown` 后：分块数不超过 `reply.maxBubbles` 且不含块级 Markdown 的照常按气泡发送 Markdown 原文；分块数超过 `reply.maxBubbles`，或回复里有明显的行首有序列表（`1.`、`1、`、`1)` 等）、无序列表（`- `、`* `、`+ `、`• ` 等）、Markdown 表格（表头行 + 全是 `---` / `:---` / `---:` 的分隔行）、围栏代码块（三个反引号或 `~~~`）的，把**原始 Markdown**交给 `markdown-it` 转成 HTML，再由本机 Chrome / Edge 无头模式（CDP）截图成 PNG，通过 `send_image` 直接以图片消息发出。块级触发不看分块数，短列表、短表格、短代码块也会转图；行内代码（单反引号或同一行闭合的反引号串）、加粗、斜体不触发。DSH 会话里的原始回复不受影响。

渲染细节：

- 默认浅色主题、页面宽 `820px`、正文 `24px`、行高 `1.66`；可切换深色或跟随系统主题，并调整宽度、每张最大高度与字号。中文笔画在小图上容易糊，所以字大、单图矮。
- 开启分页时每张图高度默认封顶约 `1100px`，按标题树递归分页：超高一节先试整节成页，放不下就让孩子节点各自分页，并把父标题作为上下文重复到续页顶部；节前导语并入第一张，放不下则单独成页。叶子按原子块装箱，超高原子块再拆：代码块、表格、列表、段落尽量按行/行项/列表项分页，并在续页顶部补上代码语言、表头、列表续标或父标题；图片等比缩放后独占一页。`strict` 模式下每个完整原子/子树独占页面，`pack_siblings` 模式下同一父节点下完整的兄弟子树和尾页会贪心拼页。关闭分页（`render.paginate: false`）则整篇渲染成一张长图。
- 浏览器查找顺序：环境变量 `DSH_QQ_BROWSER` → Windows 的 Chrome → Edge（也会在 `PATH` 找 `chrome.exe`/`msedge.exe`）；macOS / Linux 同理。
- 找不到浏览器、渲染超时或一张都没发出去时，自动回退到合并文字发送；渲染出的 PNG 保存在系统临时目录 `dsh-qq-rendered/`，3 天后清理。
- 触发判断用原始文本的分块数或行首列表、表格、围栏代码块标记，不是清洗后的文本长度；`maxBubbles` 设为 `0` 可关闭图片渲染；`reply.plainMarkdown` 开启时图片渲染也不生效。

## 工具

插件向 DSH 会话注册以下工具；实际可用范围按角色区分：

| 工具 | 作用 |
| --- | --- |
| `send_image` | 发送图片到当前 QQ 聊天（访客只能发收藏区表情，不能传本机路径或外部 URL） |
| `send_file` | 发送本地文件到当前 QQ 聊天（仅管理员） |
| `recall_msg` | 撤回机器人自己刚发出的消息 |
| `poke` | 戳一戳当前聊天里的人（群聊默认戳最近发言的人，私聊戳对方；Napuketto 当前不支持 `send_poke`，会返回明确提示） |
| `sticker_search` | 在收藏表情库中检索表情（管理员、访客） |
| `sticker_add` | 将图片收入收藏表情库（仅管理员；会读本机文件） |
| `sticker_remove` | 从表情库删除表情（仅管理员） |
| `sticker_random` | 随机抽取一张表情（仅管理员；会读本机收件箱） |
| `schedule_wake` | 登记一次性定时唤醒（仅管理员） |
| `qq_handover` | 自动交接整理回合里向新窗口提交交接正文（仅管理员） |

访客（私聊访客与所有群聊）只注册表情搜索、收藏区发图、撤回与戳一戳；工具的具体说明由插件在运行时注入。

## 随机静默唤醒

- 距上次聊天活动一段随机时间后触发，私聊默认开启，群聊默认关闭。
- 到点若处于 `quietHours` 或 OneBot 尚未连接则跳过；每天有次数上限。
- 唤醒后助手会先安静整理自己的笔记，再挑自己真正感兴趣的话题聊天；最后发送纯文字。需要保持安静时回复 `[SILENT]`，这次唤醒计入每日次数。
- 调度状态保存在 `stateDir/random-wakes.json`，重启后继续沿用。

## 睡前与醒后唤醒

- 跟随 `quietHours` 的起止时间：睡眠开始前 `wake.sleep.bedBeforeMinutes` 分钟生成晚安，醒后 `wake.sleep.wakeAfterMinutes` 分钟生成问早。
- 例如 `quietHours` 为 `02:00`–`07:00`、`bedBeforeMinutes: 5`、`wakeAfterMinutes: 1`，会在 `01:55` 道晚安、`07:01` 问早。
- 生效范围默认是所有人：管理员私聊、访客私聊（`wake.sleep.guests`）与白名单群聊（`wake.sleep.group`）；关掉对应开关即可把某类会话排除在睡前、醒后和睡着期间积压消息的主动唤醒之外。
- 免打扰期间能唤醒的消息先攒在 `stateDir/quiet-backlog.json`，不会唤醒回合；起床唤醒时作为「你睡着期间收到的消息」拼在问早提示后面，随这条唤醒一起交给模型（原图会一并作为附件传出，插件重启后只保留文本行）。`wake.sleep.enabled` 关闭时，免打扰一结束就由下一个检查周期发起一次「睡醒」唤醒把这批消息带走。每个房间最多积攒 500 条，超出丢最旧的并在提示里注明省略条数。
- 触发时走正常聊天队列生成并发送消息，不限制纯文本，也可以使用当前聊天可用的图片、表情或文件工具；随机唤醒在睡前开口到醒后开口之间暂停，作息唤醒完成后重新计时。
- 调度状态保存在 `stateDir/sleep-wakes.json`；同一次作息只发一次，OneBot 未连接时不触发，重连后只补发 10 分钟内刚过点的开口。

## DSH 设置页

插件自带「QQ 配置」设置页，直接读写实际使用的 `stateDir/config.json`。页面按「连接与访问 / 回复与图片 / 主动行为 / 人设与上下文 / 表情」分组；「连接」里是内置 Napuketto 的 QQ 号输入、启动/停止、状态、二维码与日志，原有 OneBot 地址/QQ 号/令牌收在「手动配置 OneBot」里。唤醒节奏、收尾超时、随机唤醒检查间隔和唤醒消息附带信息收在默认折叠的「高级」里。回复格式用「纯文本 / Markdown」二选一，选 Markdown 后展开长回复图片设置。个人白名单每条是「QQ 号 + 角色（管理员 / 访客）」，添加时同样要填这两个字段：QQ 号 5–12 位数字、默认角色访客，角色选择管理员时在下方显示红字提醒「管理员可让当前 BOT 操作本机，请确认你信任此人。」，同一 QQ 不能重复或同时占两个角色。保存结果通过 DSH 页面顶部居中的 Toast 提示（成功带绿色对勾，需重启的提示带警告图标），不放在表单内容里。令牌输入框不回显原值；保存前会校验并备份为 `config.json.bak`。

界面遵循 [设置页设计规范](docs/design_style.md)：颜色、圆角、字号和间距集中在 `.dsh_qq_root` 的 `--dsh_qq_*` token 中，取值映射自 DSH 设置页与 primitives 的语义变量；每个分组内容放在贴合 DSH 样式的圆角面板里，输入、下拉、按钮、开关和选中态使用同一套控件规格。

## 测试

```bash
node --test test/*.test.mjs
```

测试使用合成数据，全部依赖内置 Node.js 测试运行器，可以直接在本地执行。

## 许可

本项目采用 [MIT + No Capture License (MITNC-1.1)](LICENSE)：向非排除主体授予 MIT 式的使用、修改与分发权利；对训练公开第三方作品后对公众限制研究、却对内部模型保留无限制，或只向特定群体开放前沿能力的 AI 实验室及其关联方、代理与产品，不授予任何权利。衍生作品须保留同样的条款。

完整条款见 [LICENSE](LICENSE)，许可原文来自 [the-shop/mitnc](https://github.com/the-shop/mitnc)。
