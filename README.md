# dsh-qq

[![Version](https://img.shields.io/badge/version-0.1.15-blue?style=flat-square)](package.json)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![OneBot](https://img.shields.io/badge/OneBot-v11-00A8E8?style=flat-square)](https://onebot.dev)
[![QQ](https://img.shields.io/badge/IM-QQ-12B7F5?style=flat-square&logo=tencentqq&logoColor=white)](https://qq.com)
[![DSH](https://img.shields.io/badge/DSH-plugin-6B5BFF?style=flat-square)](https://github.com/deepseek-ai)
[![GitHub](https://img.shields.io/badge/GitHub-LaoBiDeng321%2Fdsh--qq-181717?style=flat-square&logo=github&logoColor=white)](https://github.com/LaoBiDeng321/dsh-qq)
[![License: MITNC-1.1](https://img.shields.io/badge/License-MITNC--1.1-red.svg)](LICENSE)

`dsh-qq` 是运行在 DeepSeek Harness（DSH）宿主进程内的 QQ 通道插件。它通过 OneBot v11 正向 WebSocket 连接 QQ 机器人账号，把每个私聊或群聊映射到独立的 DSH 原生会话，让宿主里的助手直接在 QQ 中收发消息、读写工作区、处理文件与表情，并参与群聊互动。

## 它做什么

- **会话桥接**：私聊和群聊各自维护独立会话，支持白名单与群聊触发词。
- **消息收发**：文本、回复引用、@ 昵称解析、入站缓冲与分段发送。
- **富文本消息**：解析 JSON、XML、Ark、Markdown 卡片、合并转发、戳一戳、撤回等事件。
- **文件收发**：发送本地文件；捕获入站文件、按文件头识别类型并落到本地收件目录。
- **表情系统**：QQ 原生表情目录与收发映射；收藏表情的检索、入库、删除和随机发送。
- **主动行为**：`schedule_wake` 定时唤醒；随机静默唤醒会在空闲后自主醒来，先整理笔记，再挑话题聊天。
- **会话人格**：按 DSH profile 中的人设与工作区运行，保留每个聊天的上下文和记忆文件。

## 依赖

- [DeepSeek Harness](https://github.com/deepseek-ai) 桌面版或宿主环境
- [OneBot v11](https://onebot.dev) 实现（如 SnowLuma、NapCat 等），启用正向 WebSocket，并提供媒体上传能力
- [Node.js](https://nodejs.org) >= 20（项目依赖见 [package.json](package.json)）

## 仓库结构

```text
dsh-qq/
├─ index.js                 # 插件入口、事件处理、消息投递与工具装配
├─ cordis.patch.yml         # DSH bundle 注入配置
├─ package.json
├─ README.md
├─ .gitignore
├─ lib/
│  ├─ buffer.mjs            # 消息缓冲与合并
│  ├─ caption.mjs           # 表情批量描述
│  ├─ cards.mjs             # 卡片与富媒体解析
│  ├─ chat.mjs              # 会话桥接、工具注册与能力装配
│  ├─ embed.mjs             # 向量检索
│  ├─ events.mjs            # QQ 事件分流
│  ├─ faces.mjs             # QQ 原生表情映射
│  ├─ inbox.mjs             # 入站文件识别与保存
│  ├─ knobs.mjs             # 配置默认值与热重载
│  ├─ log.mjs               # 日志
│  ├─ onebot.mjs            # OneBot v11 连接
│  ├─ persona.mjs           # 人设与提示词
│  ├─ plain.mjs             # 回复文本清洗
│  ├─ random-wake.mjs       # 随机静默唤醒
│  ├─ schedule.mjs          # 定时唤醒
│  ├─ skills.mjs            # 工作区技能加载
│  └─ stickers.mjs          # 收藏表情库
├─ scripts/
│  └─ build_faces.mjs       # 生成 QQ 表情目录（维护用）
└─ test/
   ├─ events_cards.test.mjs
   ├─ faces.test.mjs
   ├─ inbox.test.mjs
   ├─ random-wake.test.mjs
   ├─ schedule.test.mjs
   └─ workspace-config.test.mjs
```

## 安装

`dsh-qq` 直接从 GitHub 仓库安装，由 DSH 的插件管理器拉取源码并安装依赖。

### 从 GitHub 源安装

```bash
dsh plugin --profile <profile> add github:LaoBiDeng321/dsh-qq
```

DSH 桌面版也可以在 **插件 → 添加插件** 中填入仓库地址 `github:LaoBiDeng321/dsh-qq`，安装后在插件页启用。

也可以将仓库提交到 DSH 插件市场的社区收录列表（[awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)），条目指向 GitHub 仓库即可，插件市场会读取仓库中的 `package.json` 与 README。

### 可选：安装配套会话预设

`dsh-qq` 会优先给 QQ 会话挂载 `qq-chat` 预设（未安装时自动回退到宿主默认预设）。建议一并安装配套的 [dsh-qq-chat-preset](https://github.com/LaoBiDeng321/dsh-qq-chat-preset)：它让插件工具走原生直连，避免 PTC 工具链重复注入工具结果，并精简 QQ 场景不需要的工具。

```bash
dsh plugin --profile <profile> add github:LaoBiDeng321/dsh-qq-chat-preset
```

DSH 桌面版也可以在 **插件 → 添加插件** 中填入 `github:LaoBiDeng321/dsh-qq-chat-preset`。

## 初次使用

第一次安装时，本机通常还没有状态目录、工作区和人设目录。

下面这些默认路径都以 `$DSH_HOME` 为根；**Windows 普通用户视角**下，`$DSH_HOME` 默认是 `%USERPROFILE%\.dsh`（例如 `C:\Users\你的用户名\.dsh`，是隐藏文件夹），macOS / Linux 下是 `~/.dsh`。所以不配置任何路径时，文件实际会生成在：

- 状态目录：`%USERPROFILE%\.dsh\dsh-qq\`，日志在 `%USERPROFILE%\.dsh\dsh-qq\logs\`
- 聊天工作区：`%USERPROFILE%\.dsh\qq-hosts\<人设>\<private 或 group>-<QQ号>\`，例如 `%USERPROFILE%\.dsh\qq-hosts\fish\private-10001\`
- 表情目录：`%USERPROFILE%\.dsh\qq-stickers\`（内含 `emojis\` 与 `inbox\`）
- 人设目录：`%USERPROFILE%\.dsh\personas\<人设>\`（不会自动创建；自定义人设时手动建 `instruction\behavior.txt`）

如果设置了 `DSH_HOME` 环境变量，或者配置了 `stateDir` / `workspaceRoot` / `personasRoot` / `stickers.dir`，则以对应配置的路径为准。创建时机：状态目录（含 `logs\`）和表情目录在插件启动时创建；聊天工作区在第一次收到该聊天的消息时创建；人设目录和 `notes.md` 不会自动创建。

按下面的顺序处理即可：

1. **配置 OneBot**：编辑插件配置（或创建 `stateDir/config.json`），至少填写 `onebot` 连接信息和 `access.owners` / `access.groups` 白名单；否则插件不会响应任何聊天。修改配置文件后会在几秒内自动重载。
2. **状态目录**：默认是 `$DSH_HOME/dsh-qq`（可用 `stateDir` 覆盖），首次启动会自动创建，日志位于 `stateDir/logs/`。
3. **聊天工作区**：默认是 `$DSH_HOME/qq-hosts/<人设>/<类型>-<QQ号>/`（可用 `workspaceRoot` 覆盖）。第一条消息到来时会自动创建，并写入一份 `AGENTS.md` 说明；不需要自己准备文件夹。`notes.md` 也不用预先创建——让助手记东西时会自己写入，Markdown 或纯文本内容都行。需要单独调某个聊天的行为时，可在工作区根目录放一个 `dsh-qq.json`，见下一节。
4. **人设目录**：默认是 `$DSH_HOME/personas/<人设>/`（可用 `personasRoot` 覆盖）。首次使用没有这个目录是正常的，插件不会替你生成人设；没有时使用宿主默认人设。要自定义人设时，创建 `personas/<人设>/instruction/behavior.txt` 写人设正文（支持 `{{master}}`、`{{masterName}}`、`{{self}}` 占位符），可选创建 `persona.json` 配置技能；目录名要与 `config.json` 的 `persona` 一致。
5. **表情目录**：默认是 `$DSH_HOME/qq-stickers/`（可用 `stickers.dir` 覆盖），启动时会自动创建 `emojis/`（收藏表情）和 `inbox/`（收到的未打标图片）。

一个可以直接复制修改的最小 `stateDir/config.json`：

```json
{
  "onebot": { "url": "ws://127.0.0.1:3001/", "botUin": 10002, "token": "" },
  "access": { "owners": ["10001"], "groups": ["20001"], "triggerNames": ["小助手"] }
}
```

启动后可以看 `stateDir/logs/` 里的日志确认加载情况：出现 `plugin: 启动`、`onebot: connected` 就说明插件已经起来了；如果日志里没有收到消息，优先检查白名单、群聊触发词和免打扰时段。

### 配置 OneBot 连接

安装后，在插件配置中填入 OneBot 正向 WebSocket 地址即可：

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

每个部署实例的状态放在 `stateDir` 中，其中包含 `config.json`、收件目录、消息缓冲状态和随机唤醒状态。默认路径是 `$DSH_HOME/dsh-qq`；也可以通过插件配置的 `stateDir` 或环境变量 `DSH_QQ_STATE_DIR` 指定。状态目录已写入 `.gitignore`。

## 配置

`stateDir/config.json` 示例：

```json
{
  "onebot": { "url": "ws://127.0.0.1:3001/", "botUin": 10002, "token": "" },
  "access": {
    "owners": ["10001"],
    "groups": ["20001"],
    "triggerNames": ["小助手", "assistant"]
  },
  "quietHours": { "enabled": true, "start": "00:00", "end": "07:00" },
  "delays": { "enabled": true, "minSeconds": 16, "maxSeconds": 40 },
  "reply": { "chunkChars": 1200, "maxBubbles": 5, "plainMarkdown": true, "turnTimeoutMs": 0 },
  "randomWake": {
    "enabled": true,
    "private": true,
    "group": false,
    "meanMinutes": 300,
    "minMinutes": 120,
    "maxMinutes": 480,
    "dailyMax": 2,
    "tickSeconds": 60
  }
}
```

常用字段：

- `onebot.token`：OneBot 访问令牌。留空时，插件会尝试从状态目录上一级的 `snowluma-runtime/config/onebot_<botUin>.json` 读取对应端口的 `accessToken`；使用其他 OneBot 实现时直接填写。
- `access.owners` / `access.groups`：允许响应私聊的 QQ 号和允许响应的群号；`triggerNames` 是群聊唤醒词。
- `quietHours`：免打扰时段，期间收到的消息直接丢弃。
- `delays`：入站消息缓冲延迟，避免连发消息拆成多轮回复。
- `reply`：单条消息长度、最大气泡数、是否把 Markdown 回复转换成适合 QQ 的纯文本；超过 `maxBubbles` 条时会把全部内容合并发送（合并后过长再接安全长度切分），不再截断丢弃。`turnTimeoutMs` 是单轮收尾超时（毫秒），默认 `0` 表示关闭，设置正数后才在超过该时间未收到 `turn/end` 时中止等待。
- `randomWake`：随机静默唤醒参数，详见下文。
- `persona`、`workspaceRoot`、`personasRoot`、`stickers.dir`：按需覆盖默认的人设、工作区和表情目录。
- `stickerEmbed`：配置 `node` 与 `script` 后启用表情向量检索；使用默认配置时采用关键词检索。
- `caption`：设置 `enabled: true` 后批量生成表情描述，可配置 `cwd`、`batch`、`gapMs`。

### 工作区级配置覆盖

每个聊天工作区根目录可以放一份可选的 `dsh-qq.json`，只覆盖这个聊天自己的行为配置；文件不存在或没写的字段自动沿用公共的 `stateDir/config.json`，类似 skill 的工作区本地覆盖。

```json
{
  "quietHours": { "enabled": false },
  "reply": { "chunkChars": 600, "maxBubbles": 3 },
  "delays": { "minSeconds": 5, "maxSeconds": 15 },
  "wake": { "groupTriggerMs": 30000, "sleep": { "enabled": false } },
  "randomWake": { "enabled": false }
}
```

- 可覆盖的配置段：`access`、`quietHours`、`delays`、`context`、`reply`、`wake`、`randomWake`；对象字段按层合并，数组字段整体替换，未写字段沿用公共值。
- `onebot`、`persona`、`workspaceRoot`、`personasRoot`、`stickers` 等连接与路径配置保持全局，不随工作区变化。
- 修改后下一轮消息/唤醒立即生效；工作区没有 `dsh-qq.json` 时不产生额外配置影响。

## 工具

插件向 DSH 会话注册以下工具：

| 工具 | 作用 |
| --- | --- |
| `send_image` | 发送图片到当前 QQ 聊天 |
| `send_file` | 发送本地文件到当前 QQ 聊天 |
| `recall_msg` | 撤回机器人自己刚发出的消息 |
| `sticker_search` | 在收藏表情库中检索表情 |
| `sticker_add` | 将图片收入收藏表情库 |
| `sticker_remove` | 从表情库删除表情 |
| `sticker_random` | 随机抽取一张表情 |
| `schedule_wake` | 登记一次性定时唤醒 |

工具的具体说明由插件在运行时注入。

## 随机静默唤醒

- 距上次聊天活动一段随机时间后触发，私聊默认开启，群聊默认关闭。
- 到点若处于 `quietHours` 或 OneBot 尚未连接则跳过；每天有次数上限。
- 唤醒后助手会先安静整理自己的笔记，再挑自己真正感兴趣的话题聊天；最后发送纯文字。需要保持安静时回复 `[SILENT]`，这次唤醒计入每日次数。
- 调度状态保存在 `stateDir/random-wakes.json`，重启后继续沿用。

## 测试

```bash
node --test test/*.test.mjs
```

测试使用合成数据，全部依赖内置 Node.js 测试运行器，可以直接在本地执行。

## 许可

本项目采用 [MIT + No Capture License (MITNC-1.1)](LICENSE)：向非排除主体授予 MIT 式的使用、修改与分发权利；对训练公开第三方作品后对公众限制研究、却对内部模型保留无限制，或只向特定群体开放前沿能力的 AI 实验室及其关联方、代理与产品，不授予任何权利。衍生作品须保留同样的条款。

完整条款见 [LICENSE](LICENSE)，许可原文来自 [the-shop/mitnc](https://github.com/the-shop/mitnc)。
