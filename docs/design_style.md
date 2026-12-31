# dsh-qq 设置页设计规范

本规范约束 `client.js` 中 QQ 配置页的样式、组件结构和交互反馈。目标是让这个页面看起来像 DeepSeek Harness 设置页的一部分，而不是一个独立风格的外挂表单。

## 1. 依据与优先级

1. 主题取色、圆角、控件高度和设置面板结构以 DSH 自带的设置页与 primitives 为准。
2. 具体样式只引用 `.dsh_qq_root` 里定义的 `--dsh_qq_*` token。
3. 规则里不直接写颜色、圆角、字号和布局间距，需要新值时先补 token。
4. 仍遵守项目前端的通用约束：不用渐变、只保留一个主色、不用 emoji 当图标、最多 4 种字号、间距为 8 的倍数、不卡片套卡片、阴影只给浮层、没有真实数据就留空、加载时做预填充。

## 2. 色彩

所有颜色都由 DSH 语义变量映射而来，浅色与深色主题自动继承。

| 本页 token | 来源 | 用途 |
| --- | --- | --- |
| `--dsh_qq_color_text` | `--dsw-alias-label-primary` | 正文、标题、标签 |
| `--dsh_qq_color_text_secondary` | `--dsw-alias-label-secondary` | 说明、元信息、次要按钮文字 |
| `--dsh_qq_color_text_tertiary` | `--dsw-alias-label-tertiary` | placeholder |
| `--dsh_qq_color_surface` | `--dsw-alias-bg-layer-1` | 输入框、下拉框、选中的列表标签底 |
| `--dsh_qq_color_hover` | `--dsw-alias-interactive-bg-hover` | 悬停底色、版本标签底 |
| `--dsh_qq_color_active` | `--dsw-alias-interactive-bg-active` | 按下底色 |
| `--dsh_qq_color_border` | `--dsw-alias-border-l2` | 面板内分隔线、横幅边框 |
| `--dsh_qq_color_border_outline` | `--dsw-alias-border-l3` | 次要按钮、分段按钮、列表标签边框 |
| `--dsh_qq_color_border_control` | `--dsw-alias-border-l4` | 输入、下拉、字段外壳边框 |
| `--dsh_qq_color_focus` | `--dsw-alias-state-business-primary` | 键盘焦点描边、控件聚焦边框 |
| `--dsh_qq_color_error` | `--dsw-alias-state-error-primary` | 校验错误、管理员风险提醒 |
| `--dsh_qq_color_panel_fill` | `--dsw-alias-settings-card-fill` | 分组面板底 |
| `--dsh_qq_color_panel_stroke` | `--dsw-alias-settings-card-stroke` | 分组面板、弹窗边框 |
| `--dsh_qq_color_primary_fill` | `--dsw-alias-button-primary-fill` | 主按钮、选中态、打开的开关 |
| `--dsh_qq_color_primary_fill_hover` | `--dsw-alias-button-primary-hover` | 主按钮与选中态悬停 |
| `--dsh_qq_color_on_primary` | `--dsw-alias-label-primary-foreground` | 主按钮、选中态、开关滑块上的文字或图形 |
| `--dsh_qq_color_switch_off` | `--dsw-alias-border-l3` | 关闭态开关轨道 |
| `--dsh_qq_color_switch_thumb` | `--dsw-alias-switch-thumb` | 关闭态开关滑块 |
| `--dsh_qq_color_select_option` | `--dsw-alias-bg-layer-2` | 原生下拉选项底色 |
| `--dsh_qq_color_mask` | `--dsw-alias-bg-mask-1` | 弹窗遮罩 |

约定：

- 页面只有一个主色来源：主按钮、打开态开关、选中态都用 `button-primary-fill`，即 DSH 主题里的中性主色；它跟随主题在浅色下为深色、深色下为浅色。
- 蓝色只用于焦点与聚焦状态，不再用来画未选中的按钮边框或选中按钮文字。
- 红色只用于错误和风险提示，不用于装饰。
- 规则里不出现新的十六进制或 `rgba()` 颜色，fallback 只写在 `.dsh_qq_root` 的 token 映射里。

## 3. 字体

只允许下面 4 档，所有 `font-size`、`line-height` 都通过 token 引用。

| token 后缀 | 字号 / 行高 | 用途 |
| --- | --- | --- |
| `xs` | 12px / 18px | 版本号、标签、横幅说明、错误、卡片文字 |
| `sm` | 13px / 20px | 正文、字段标签、输入文字、按钮、分组标题 |
| `md` | 14px / 22px | 分组标题、弹窗标题 |
| `title` | 18px / 28px | 页面标题 |

- 字重：400 用于正文与说明，500 用于字段标签、按钮、选中项、页面标题，600 用于分组标题、区块标题、弹窗标题。
- 页面标题不放大到展示型字号，保持与 DSH 设置页一致的 18px。
- 不使用斜体、字间距调整或全大写文本。

## 4. 间距与布局

间距 token：`--dsh_qq_space_1` 8px、`_2` 16px、`_3` 24px、`_4` 32px。布局中的 `gap`、`padding`、`margin` 只用这四档和 0；控件固定尺寸（32、24、36、20、16、12）属于组件规格，不是布局间距。

- 页面根：最大宽度 820px、居中，底部留 32px。
- Hero：左右排布、可换行，`gap: 16px`，`padding: 8px 0 24px`；标题为 18/28，版本标签高 24px，说明 13/20。
- GitHub 入口：32px 高的行内 outline 按钮，16px 图标加文字，不再做成卡片。
- 区块：标题在面板外，标题与面板间距 8px；相邻区块间距 24px。
- 分组面板 `.dsh_qq_panel`：左右内边距 16px，0.5px 边框，圆角 20px，底色为 settings-card-fill。
- 区块内分组 `.dsh_qq_group`：上下内边距 16px，内部间距 16px，分组之间用 0.5px border-l2 分隔，第一组不画顶线。
- 表单行：两列栅格，标签列 `minmax(128px, 168px)`，控件列自适应，列间距 24px；多行控件使用 `row_top` 顶部对齐；标签最小高度 32px 与控件对齐。
- 窄屏（≤640px）：表单行改为单列，标签与控件间距 8px，页脚换行，分段按钮换到左侧。

## 5. 圆角、描边与阴影

| token | 值 | 用途 |
| --- | --- | --- |
| `--dsh_qq_radius_inline` | radius-sm，8px | 列表标签、图标按钮、版本标签、折叠按钮 |
| `--dsh_qq_radius_control` | radius-md，12px | 输入框、下拉框、按钮、分段按钮、横幅、骨架、弹窗外壳 |
| `--dsh_qq_radius_dialog` | radius-lg，16px | 确认弹窗 |
| `--dsh_qq_radius_panel` | radius-xl，20px | 区块分组面板 |

- 控件与面板边框用 0.5px，颜色使用 token 指定的语义色；分隔线同为 0.5px。
- 阴影只允许出现在浮层：`.dsh_qq_dialog` 使用 DSH 的 prominent/shadow-lv3 变量。页面内卡片、按钮、标签一律不加阴影。
- 不使用渐变、纹理或半透明自造底色。

## 6. 控件规格

### 按钮

- 高度 32px，左右内边距 16px，圆角 12px，字号 13/20，字重 500。
- 次要按钮：透明底、0.5px border-l3；悬停用 hover 底色，按下用 active 底色。
- 主按钮：`primary-fill` 底、`on-primary` 文字、无边框；悬停用 `primary-fill-hover`。
- 禁用：透明度 0.4，`cursor: not-allowed`。
- 键盘焦点：2px 焦点描边，外偏移 2px。

### 输入框、下拉框、字段外壳

- 高度统一 32px，圆角 12px，底色 bg-layer-1，0.5px border-l4，左右内边距 8px，字号 13/20。
- 聚焦只改变边框颜色为焦点色，不换底色、不加阴影。
- placeholder 用 tertiary，不再用 opacity 模拟浅色。
- 错误态：边框改为错误色；错误文字 12/18 位于控件下方。
- 禁用：透明度 0.5，只读样式不变。
- 原生 `select` 保留系统下拉交互，选项底色取 layer-2，`color-scheme` 随浅色/深色切换。
- 输入框后带独立按钮时使用 `action_row`，各自是独立 32px 控件，间距 8px；输入框后紧跟单位时使用单一字段外壳 `field`，内部输入框无边框铺满外壳。两种形态不得混用。

### 开关

- 轨道 36×20，圆角全圆，内边距 2px。
- 关闭：轨道 border-l3，滑块 switch-thumb；打开：轨道 primary-fill，滑块 on-primary 并向右平移 16px。
- 禁用透明度 0.5；键盘焦点使用统一焦点描边。

### 分段按钮与主题选择

- 高度 32px，左右内边距 16px，圆角 12px，字号 13/20，字重 500。
- 未选中：透明底、border-l3 边框、正文色；悬停只换 hover 底色。
- 选中：primary-fill 底、on-primary 文字、无边框；悬停使用 primary-fill-hover。
- 主题选择每项最小宽度 88px。
- 分段组整体靠右，窄屏改为靠左并允许换行。

### 列表标签与白名单

- 列表标签高 24px（紧凑尺寸），圆角 8px，0.5px border-l3，底色 layer-1，文字 12/18，超长省略。
- 标签删除按钮宽 24px，图标 12px，悬停用 hover 底色与正文色。
- 白名单条目：每行高 32px，QQ 号占满剩余宽度，角色下拉固定 96px 并复用输入框外壳规格，删除按钮为 32px 方形图标按钮、圆角 8px。
- 新增行顺序固定为：角色下拉、QQ 号输入、添加按钮；校验失败时禁用添加并展示错误。
- 角色为管理员时，在该行下方与新增行下方都以 12/18 错误色展示固定提醒：“管理员可让当前 BOT 操作本机，请确认你信任此人。”

### 区块、折叠与弹窗

- 区块标题 14/22、字重 600，位于面板外；标题右侧可放 12/18 的 meta 或折叠按钮。
- 分组标题 13/20、字重 600；分组说明 12/18 次要色。
- “高级”折叠项收起时不渲染空面板，只保留标题与展开按钮；展开后进入面板，箭头旋转 180°。
- 弹窗：遮罩用 mask token 并带 DSH 的模糊变量；最大宽度 440px，内边距 24px，间距 16px，圆角 16px，边框用面板描边 token，底色用面板填充 token，阴影用 prominent/lv3，标题 14/22 600，正文 13/20 次要色，操作区右对齐间距 8px。
- 保存成功等全局反馈使用 DSH 自带 `Toast`，不自行绘制页面内成功横幅；字段级错误仍留在字段下方并使用 `role="alert"`。
- 加载态使用 32px 高的骨架占位并预填充布局；没有真实数据的列表保持空白，不用假数据占位。

## 7. 状态与动效

- 常规过渡只作用于背景、边框颜色、文字颜色与箭头旋转，统一 `0.12s ease`。
- 不移动布局、不做缩放弹跳。
- 在 `prefers-reduced-motion: reduce` 下关闭全部过渡。
- 所有可交互元素都有 hover、active（按钮）、focus-visible、disabled 中适用的状态；开启态控件使用 `aria-checked` 暴露状态。

## 8. 可访问性

- 仅图标的按钮必须带 `aria-label`；弹出的确认框使用 `role="dialog"`、`aria-modal`，错误提示使用 `role="alert"`。
- 图标使用内联 SVG，不用 emoji 或字符图标。
- 可点击区域：主要按钮与输入框高度 32px，图标按钮 32px；只有列表标签内的删除按钮因紧凑规格为 24px。
- 信息层级不能只靠颜色表达：错误有文字说明，选中态除颜色外还有 `aria-checked`。

## 9. 代码组织与命名

- 类名统一 `dsh_qq_` 前缀加 snake_case；本页 token 统一 `--dsh_qq_` 前缀。
- 样式集中在 `client.js` 顶部的 `CSS` 常量，规则按 Hero、区块、表单行、输入、按钮、开关、分段、标签、白名单、页脚、弹窗顺序排列。
- 组件用函数式组件，命名 snake_case；`Section` 负责把实际存在的子内容包进 `.dsh_qq_panel`。
- DSH 升级后若原生 token 改名，只改 `.dsh_qq_root` 的映射表和对应测试，不改具体组件规则。

## 10. 变更检查清单

- 新增样式只引用 `--dsh_qq_*` token；没有新增颜色、字号、圆角或不在 8px 栅格上的间距。
- 页面最多 4 档字号；没有渐变；阴影只在弹窗；没有 emoji 图标。
- 新控件具备默认、hover、active/focus、disabled、错误/选中态中适用的部分。
- 浅色、深色、窄屏与减少动效下都不破版。
- 运行 `node --test test/client.test.mjs`，其中“unified DSH design standard”用例会校验 token、字号、阴影数量与面板结构；同时确认总测试集全绿。
- 涉及组件结构或交互变更时，同步更新本规范的相关条目。
