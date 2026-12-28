# UI 绘制与官方控件复用

插件里任何可见控件，先查官方共享控件库，再决定是否自绘。DSH 已经内置了一个「供所有插件使用的 UI 库」——`@deepseek-ai/dsh-client-ui-primitives`。它和 React 一样属于客户端**共享模块基座**，由宿主在运行时直接应答，插件无需安装运行时依赖即可复用其中的官方控件及其样式。

官方规则（[ui-primitives 组件目录](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/client/ui-primitives/README.zh.md#component-catalog)）：

> 在功能包里写控件之前，先查这张表。插件无法导入另一个插件的组件，因此本包是控件唯一可以共享的地方：合适的就复用，有意的视觉差异提升成 prop，而不是另起一份拷贝。

## 怎样接入

构建已把官方控件库设为 external（见 `build-clients.mjs` 的 `sharedExternals`），factory 里保留一条裸 `require`，由宿主模块表解析。源码直接按包名 `/client` 子路径导入即可：

```js
import { Button, Switch, SegmentedTabs } from '@deepseek-ai/dsh-client-ui-primitives/client'
```

- 不要把它打进 bundle，也不要在 `dsh.client.external` 里重复声明——它本就在共享基座内（同 `react`）。
- 控件自带官方样式（CSS Modules 随官方包注册），无需插件再写一份控件 CSS，也不要覆盖其材质或几何。
- 控件不读应用 locale：每段面向用户的文案都要通过 `label` / `closeLabel` 等 prop 传入，用插件自己的 `t`。
- Node 测试用 `scripts/primitives-stub.mjs` 的桩解析该 require；真实渲染核对需重启 DSH 桌面端。

## 常用控件目录

完整目录见官方 README，下面是本仓库最常用的部分。`size`、`variant` 等以官方源码为准。

| 控件 | 用途 | 关键 props |
|---|---|---|
| `Button` | 可点击操作 | `variant: primary/ghost/outline/toolbar`（默认 ghost）、`size: md/sm`、`icon`；原生 button 属性透传，ref 指向原生按钮 |
| `Switch` | 双态开关 | `checked`、`onChange(next)`、`label`（必填）、`disabled`、`describedBy` |
| `SegmentedTabs` | 互斥分段标签（带滑动指示与方向键） | `items:[{value,label,id,panelId}]`、`value`、`onChange`、`label`、`size: md/sm`；面板由调用方渲染 |
| `SegmentedControl` | 互斥模式切换卡片/面板 | 类似 SegmentedTabs，选中项由调用方持有 |
| `Checkbox` | 带标签复选框 | 受控状态、`label`、`indeterminate`、`modalAutofocus` |
| `Input` | 单行文本输入（搜索/行内表单） | 原生 input 属性透传，`icon`，ref 指向原生输入框 |
| `Menu` / `MenuItemButton` | 下拉/上下文菜单 | `open`、`anchor`、`items`、`selectedId`、`onSelect`、`onClose`、`portal`、`search`；组件行用 `MenuItemButton` |
| `Modal` | 居中模态弹框 | `open`、`onClose`、`title`、`closeLabel`、`footer`、`children`；初始焦点用 `data-modal-autofocus` |
| `Tooltip` / `HoverCard` | 悬停/聚焦提示、可读预览 | 锚定克隆子元素，`portal` 避免裁剪 |
| `Toast` | 顶部瞬时横幅 | `holdMs`，浅/深色均用主题提示色 |
| `Tag` / `Pill` | 只读徽章 / 可选胶囊 | `Tag.tone`；`Pill.active`+`onClick` |
| `icons/*` | 官方图标 | `IconXxxOutlineRegular/Medium`，`size`；经 `<use>` 引用主题 sprite，继承 `currentColor` |

选型易混点：只读 11px 徽章用 `Tag`，可选胶囊用 `Pill`；一组彼此独立的 chip 用一排 `Pill`，互斥模式选一用 `SegmentedControl`/`SegmentedTabs`。

## 自绘的边界

- **标准控件一律复用官方**：按钮、开关、复选、分段、输入、菜单、模态、提示、图标等，官方目录里有的就不要自绘。
- **可以自绘**：官方目录没有的自定义复合组件、业务专属布局。此时仍只用宿主主题变量（见下）。当第二个插件也需要同一个自定义复合组件时，把它提升为仓库根 `shared/` 下的共享源码模块（构建期打包），而不是各画一份或互相导入插件目录。
- **禁止**：导入其他功能插件目录（`packages/<其他插件>/`）下的私有源码；复制官方已有控件（含 `RiskConfirmation`、权限图标、模态等）；依赖构建生成的类名；覆盖官方控件的材质/几何。跨插件导入只允许指向 `shared/` 或官方共享模块，`scripts/checks/packages.mjs` 会强制检查。
- 设置页仍由 `settings-silicon-based` 集中绘制，见 [配置接入指南](settings.md)。

### 共享层边界

- 不维护跨插件的全局样式文件或第二套 token；`--dsw-*` 与 ui-theme 的样式表就是全局样式层。
- 不给官方控件再加统一的仓库封装（如 `SbcSwitch`）：直接按包名导入官方控件。
- 共享源码统一放在仓库根 `shared/` 目录：`shared/model-picker/`（模型选择器复合组件，供模型选择器、设置模型行、子智能体设置复用）、`shared/model-catalog.js`、`shared/host-config.js`（Host 配置桥接纯逻辑）等。**不要把非插件目录放进 `packages/` 下**——构建与检查把 `packages/*` 全部视为独立插件包。
- 模型插件在 `conversation.input.model` 注册 `ComposerModelPicker`，与 `/model` 共用会话目录。分栏保留供应商、模型徽标和思考强度滑杆。官方子槽由官方菜单独占，团队按钮单独放在 `conversation.input.right`。设置页和子智能体模板使用共享 `ModelPicker` 单选控件，不能修改当前会话。`shared/model-picker/preferences.js` 负责同步图标开关和分栏宽度，模型插件激活时负责持久化。

## 样式规范（自绘部分）

摘要自官方 [Web 样式参考](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/web-styling.zh.md)，token 值以 `ui-theme` 为准：

- 颜色只用 `--dsw-alias-*` 语义 token；不得写颜色字面量、十六进制、颜色函数或 `white`/`black`，不得复制静态色板值。
- 明暗差异写成以主题变量为参数的 `light-dark()`；其他明暗差异（图片/canvas/第三方库）在 JS 里读 `useTheme` / `ctx.theme.getTheme()`，只判断 `active.colorScheme`。**不读写 `body[data-ds-dark-theme]` 或 `html[data-ds-theme-source]`。**
- 字体大小必须与行高配对；已有角色匹配时用主题排版变量。
- 高层级表面（菜单、浮层、对话框、面板、输入框）`border: 0`，用 `--dsw-elevation-panel/prominent/soft` 投影；中性发丝描边一律 `0.5px`，状态色 border 保持 `1px`。不得把 `--dsw-alias-border-*` border 与 elevation 投影配对。
- 正圆/胶囊 `border-radius`（`50%`/`100%`/胶囊半径）必须配对 `corner-shape: round`。
- `:hover` 放在 `@media (hover: hover)` 内；选中/展开/按下/键盘焦点样式留在该条件外。保留清晰可见的键盘焦点与 `prefers-reduced-motion` 行为。
- 下拉/上下文/子菜单用官方 `Menu`，自定义内容用 `MenuSurface` 包裹；材质由 `--dsw-menu-surface-fill` 与 `--dsw-menu-backdrop-filter` 组成，不得覆盖。
- 模态遮罩保留黑色半透明、不模糊背景（`--dsw-mask-blur` 为 `none`）。

## 当前迁移状态与后续

已迁移控件：

- 子智能体侧栏只管理模板，使用官方 `Input`、`Button`、`Tag` 和关闭图标。运行限制与模型授权使用官方设置页。
- settings 配置页：`Switch`、`SegmentedTabs`、选项行 `Menu`（[menu.js](../packages/settings-silicon-based/src/menu.js) 只负责受控开关）；数字输入沿用 `Input`。分组/行布局对照 `GeneralSection`、`DeveloperToolsRow`、`DesktopChannelRow` 对齐了标题节奏、间距和行样式。
- 工作区右键菜单单独提供「编辑工作区外观…」，使用官方 `Modal` 和 `Button`，仅保存图标与颜色。保留官方工作区编辑、权限菜单及命令确认流程。
- 删除会话使用官方 `Modal`、`Button` 和垃圾桶图标。确认前列明删除子智能体和侧聊，初始焦点在取消按钮。忙时忽略关闭请求，结果不确定时只允许关闭。

已修正的样式违规（全插件审计）：

- model-picker `shared/model-picker/styles/picker.css`：去掉 `rgba(0,0,0,.06)` 字面量回退（官方已有 `--dsw-alias-interactive-bg-hover-danger`）；`pnav/resizer/row` 的 `:hover` 移入 `@media (hover: hover)`（选中行 hover 属选中态，保留在外）。
- prompt-optimizer `style.css`：圆形按钮补 `corner-shape: round`；`:hover` 移入媒体查询。
- mermaid `diagram.css`/`preview.css`、settings `page.css`、subagents `styles.css`：工具栏/关闭等 `:hover` 移入 `@media (hover: hover)`。
- 合规豁免（无需改）：品牌 logo 色（logos.js）、mermaid worker/导出 SVG 调色板（artwork.js，经 `useTheme(active.colorScheme)` 取明暗）、落雪/雨滴装饰粒子与 mask 的字面量——属官方插图/遮罩豁免。

保留自绘、列为后续项：

- 子智能体模板、回溯和 Mermaid 预览迁移官方 `Modal` 时，要验证嵌套菜单的焦点与 Escape。共享单选浮层已使用官方 `MenuSurface`。
- 替换子智能体 `ChoiceMenu` 时要确认 Tab 移出菜单不会提交权限变更。外观菜单也需验证官方 `Menu` 的嵌套行为。
- 回溯和 Mermaid 工具栏尚有页面级按钮可逐步换用官方 `Button`。

## 来源

- 官方仓库：`github.com/deepseek-ai/deepseek-harness`（`packages/client/ui-primitives`、`docs/web-styling.zh.md`、`packages/client/modules`）。
- 本机安装：`/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-primitives`（`src/client` 为权威源码，`README.zh.md` 为组件目录）。
