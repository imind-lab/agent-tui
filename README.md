# agent-tui

独立 TUI（终端界面）库：**opencode v1.19.5 的 fork / 提取**（MIT，见 `LICENSE`），
把 opencode TUI 的界面本体与「直连宿主」（NDJSON 直连运输层）收敛为可独立复用的
6 包 workspace。内部包名保留 `@opencode-ai/*` 不变；品牌为
`ImindDebugger 0.1.0`（`packages/tui/src/brand.ts`，可随仓改）。

> 本仓库不是 opencode 的完整发行版：服务端、桌面端、Web 端等非 TUI 运行路径已
> 裁剪，`attach` 只支持直连模式。上游基线、改动面分类（唯一事实来源
> `scripts/classification-manifest.json`）与升级流程见「升级手册」。

## Workspace

| 包 | 内容 |
|---|---|
| `packages/tui` | 界面本体（Solid + `@opentui/*` 0.9.19）：路由、侧栏、对话框族、33 个主题 JSON、键位表、测试子集 |
| `packages/opencode` | CLI 入口：`attach` 直连宿主（`src/cli/tui/direct.ts`）+ yargs 最小装配 |
| `packages/core` | 裁剪后叶子子模块（`open` / `installation/version` / `flag` / `global` / `util/glob` / `util/flock`） |
| `packages/sdk/js` | SDK v2 生成码 |
| `packages/plugin` | TUI 宿主导出面 |
| `packages/ui` | 音频资源 |

## 快速开始

要求 bun 1.4.4（`package.json` 的 `packageManager` 钉死）。

```bash
bun install
bun --cwd packages/opencode src/index.ts --version   # 冒烟：输出 local（未注入构建期版本常量），退出码 0
```

> 品牌文案 `ImindDebugger 0.1.0` 是编译期常量（`brand.ts`），版本号独立于发布 tag（当前 `v0.1.2`）；
> CLI 的 `--version` 走 `@opencode-ai/core/installation/version`，未注入
> `OPENCODE_VERSION` 时固定输出 `local`。

## 直连模式（唯一运行形态）

`attach` 是本库唯一的 CLI 命令形态，且**只支持直连模式**：launcher 设
`T32_DIRECT_BACKEND=1` 后执行 `bun src/index.ts attach http://t32.direct`
（`http://t32.direct` 是虚拟地址——TUI 进程内 `direct.ts` 的内存 fetch 拦截所有
SDK HTTP 调用，不真发网络）。TUI 进程 spawn 直连后端进程（`T32_BACKEND_BIN`，
默认 `trace32-agent`），后端只通过一对 NDJSON 管道通信：stdout 写事件/应答帧，
stdin 读 `rest`/`quit` 帧，stderr 进 `TRACE32_LOG_DIR/direct.log`。

线协议（`hello`/`event`/`rest`/`rest_reply`/`quit` 帧、hello 15s / rest 30s 超时、
stdout 只写协议帧等硬性约束）以消费方主仓
<https://github.com/imind-lab/lauterbach-trace32-agent>
的 CLAUDE.md「直连协议契约」为**唯一事实来源**——对接或改帧前必须先读那里。

第二个项目接入：实现 NDJSON 线协议的后端进程，注入 `T32_DIRECT_BACKEND=1` +
`T32_BACKEND_BIN`，其余零改动。

### 环境变量（协议层）

| 变量 | 默认 | 消费位置 | 语义 |
|---|---|---|---|
| `T32_DIRECT_BACKEND` | — | `packages/opencode/src/cli/cmd/attach.ts` | `=1` 走直连分支；未设时 `attach` 报错退出（无 HTTP 分支） |
| `T32_BACKEND_BIN` | `trace32-agent` | `packages/opencode/src/cli/tui/direct.ts` | 直连后端可执行文件，spawn 参数 `["--direct"]` |
| `T32_DIRECT_CWD` | 当前目录 | `packages/opencode/src/cli/tui/direct.ts` | 后端工作目录（workspace 解析基准） |
| `TRACE32_LOG_DIR` | `~/.agent-tui/logs` | `packages/opencode/src/cli/tui/direct.ts` | 后端 stderr 审计日志目录（`direct.log`） |
| `T32_DIRECT_STATE` | — | 消费方注入 | per-workspace 状态目录；库内不消费，launcher 按实例隔离注入 |
| `TUI_STATUS` | 见下 | `packages/tui/src/routes/home.tsx` | StartupStatus 状态横幅：指向状态 JSON 文件（默认 `~/.agent-tui/tui_status.json`）。原名 `T32_TUI_STATUS`，2026-12-08 通用化改名 |

## 升级手册（fork 维护）

上游基线：**opencode v1.19.5**（骨架 commit `593ec8a` 的 vendored 全树）。

### 事实来源：分类清单，不是本节

相对上游的改动面按五个语义类别归档，**唯一事实来源是
`scripts/classification-manifest.json`**（人工维护的分类表）+ 它的门禁
`scripts/classify-fork-diff.ts`。本节五段是从清单**派生**的导读：每段列出的
路径都能在清单里按类别查到；段外的路径保持与**基线 `593ec8a`** 逐字节一致
（注意基线是带 fork 残留的 vendored 骨架，不等于真正的 opencode v1.19.5——
详见第 1a 段的措辞说明）。

```bash
bun scripts/classify-fork-diff.ts    # 门禁：任何「有差异却未分类」的文件 → exit 1
```

清单与 git 的对应关系（基线 `593ec8a` → HEAD，共 3475 条差异）：

| 状态 | 条数 | 分类方式 |
|---|---|---|
| `M` 修改 | 40 | 逐条 manifest entry（每条都落在下面五段之一） |
| `A` 新增 | 18 | 逐条 manifest entry（15 条 `host` + 3 条 `fork-held`） |
| `D` 删除 | 3417 | **无 manifest entry**：结构性规则自动归 `prune-trim`（见第 5 段） |

> 本节不假装自己是「全部改动面」的权威列表——它是清单的导读。要看权威列表、
> 或要判断某个新差异该归哪类，读 `scripts/classification-manifest.json`；
> 门禁会替你抓住漏分类的文件。

### 1. 隔离层（category `host`，19 条）

fork 自有代码：品牌、宿主接线、fork 自有测试与工具。

**动作**：整段保留 fork 版。**上游升级不会碰这些文件**（它们要么上游不存在，
要么上游版本与 fork 版按设计分叉）；升级后只需确认清单分类没漂。

#### 1a. `host/` 目录（隔离层落点）

仓内有**两个** `host/` 目录，共**两个**文件：

| 文件 | 内容 |
|---|---|
| `packages/tui/src/host/presentation.ts` | 会话续接提示 `sessionEpilogueHost`：品牌行取 `BRAND_NAME`/`BRAND_VERSION`，resume hint 指向 `trace32-agent -s <id>`（父仓 `Cargo.toml` 的真实二进制名——通用的 `agent` 不在 PATH 上，照抄会指向 `command not found`）。fork 品牌逻辑自上游 `src/util/presentation.ts` 搬出，该上游文件已恢复与**基线**逐字节一致（`git diff 593ec8a..HEAD -- packages/tui/src/util/presentation.ts` 为空，`scripts/classify-fork-diff.test.ts` 钉住这一点；基线含 fork 残留，措辞边界见下方说明） |
| `packages/opencode/src/cli/host/brand.ts` | opencode CLI 侧品牌常量 `BRAND_NAME` / `BRAND_VERSION`，与 `packages/tui/src/brand.ts` 同源约定（`packages/opencode/src/index.test.ts` 钉住二者一致）。自上游 `src/cli/ui.ts` 搬出——那个文件里原本就地写着 `BRAND_NAME`（当时是 fork 品牌逻辑渗进上游文件内部的两处之一，另一处是 `tui/src/util/presentation.ts`，见下方不变量说明）；现在上游文件只剩两行接线（import + re-export，见第 2 段），`scripts/classify-fork-diff.test.ts` 钉住它不再含任何品牌字面值 |

**不要**以为 host 类文件都住在 `host/` 目录下——见 1b。

**本重构保证的不变量（措辞经过一次修正，别读成更强的版本）**：上游文件里**不出现 fork 品牌「字面值」**（`SudoDebugger` / `ImindDebugger` 皆不可有），只允许指向 `host/` 的 import/re-export **接线行**。品牌常量与宿主逻辑本体全部住在 `host/` 自有文件内。

原设计文档写的是更强的「上游文件恢复逐字节上游态」，那个说法有**两处**需要收紧。其一，它对活常量是假的：`util/presentation.ts` 的 `sessionEpilogue` 在调用方改指 host 版后成了**零引用死副本**，所以它能真正逐字节一致（已验 SHA256 与基线相同）；而 `cli/ui.ts` 的 `BRAND_NAME` 被同文件的 `logo()` 读取，`logo()` 又在生产路径上（`packages/opencode/src/index.ts:17` → `UI.logo()` → stderr），恢复逐字节就等于让 CLI 重新打印 `SudoDebugger`。**死副本可零 diff，活常量不能。** 两个上游文件的现状因此不同：`packages/tui/src/util/presentation.ts` 与基线逐字节一致；`packages/opencode/src/cli/ui.ts` 带两行接线。

其二，「逐字节上游态」里的**「上游」**本身也说过头了：比较基准是骨架 commit `593ec8a`，而那个骨架是**带着 fork 残留**vendored 进来的。最直接的证据是 `util/presentation.ts:13` 从基线起就写着 `trace32-agent -s`（父仓 Cargo.toml 的真实二进制名），真正的 opencode v1.19.5 不可能有这一行。所以 `upstream-identical` 的准确含义是**「与 fork 骨架零 diff」**，不是「与 opencode 上游逐字节相同」——门禁、`classify()` 和相关测试钉住的都是前者。这仍然是有用的不变量（升级时这些文件不会被触碰），但把它读成后者会在升级时得出错误结论。

#### 1b. fork 自有（非 `host/` 目录但归 `host` 类）

| 文件 | 内容 |
|---|---|
| `packages/tui/src/brand.ts` | 品牌常量 `BRAND_NAME = "ImindDebugger"` / `BRAND_VERSION = "0.1.0"` / `BRAND_LABEL`；TUI 侧品牌唯一来源 |
| `packages/opencode/src/cli/script-name.ts` | `SCRIPT_NAME = "agent-tui"` + `SCRIPT_NAME_PREFIX`：yargs 装配与 `show()` gate 同源，防 help/logo 双前缀 |
| `packages/opencode/src/cli/tui/plugin-host.ts` | no-op 插件宿主 `createLegacyTuiPluginHost()`（替代已裁的 `@/plugin/tui/runtime`），签名不变。**必须**保留 `init()` 里的 `input.runtime.setupSlots(api)`——TUI 的 `<pluginRuntime.Slot>` 是信号驱动，不跑 setupSlots 时 Slot 恒返回 null，首页只剩空壳 |
| `packages/opencode/src/config/plugin-spec.ts` | plugin spec 解析纯函数（`isAbsolutePath` 等三个），自已裁的 `@/plugin/shared` 就地搬入，副本与 v1.19.5 原实现一致 |
| `scripts/classify-fork-diff.ts`、`scripts/classification-manifest.json`、`scripts/classify-fork-diff.test.ts` | 分类门禁与其清单、测试（Task 1） |
| `scripts/reachability.ts`、`scripts/reachability.test.ts` | 可达性分析脚本与测试（Task 3）：从可达根（各包 exports + opencode CLI 入口）遍历 import 图找死代码候选。**只出候选、不做门禁**，逐个人工裁决 |
| `examples/stub-backend.ts` | 直连 NDJSON 线协议测试桩后端（hello / server.connected / rest→rest_reply / 坏帧忽略 / 单帧异常回 500 / quit 优雅退出） |
| `packages/tui/test/brand.test.ts` | 品牌常量 |
| `packages/tui/test/component/logo.test.tsx` | logo 渲染（`ImageRenderable` instanceof + ink-fills-its-box） |
| `packages/tui/test/app-lifecycle.test.tsx` | epilogue resume hint 指向 `trace32-agent` + SIGHUP teardown |
| `packages/tui/test/util/presentation.test.ts` | resume hint 二进制名断言 |
| `packages/opencode/src/index.test.ts` | scriptName 同源 + 中性 `--version` |
| `tests/direct-protocol.test.ts` | 直连 NDJSON 线协议契约 |
| `README.md` | 本文（直连模式文档、本升级手册、品牌说明） |

### 2. 上游接线点（无独立 category：跨类 import 行）

隔离层能成立，靠的是「上游文件的 import 指向 fork 落点」这一小组接线行。
它们本身不是清单条目，而是**上游文件里的差分位置**——升级时最容易被上游重写
覆盖掉，逐条核对。

**动作**：逐行核对下表；任何一行被上游改写覆盖，就按「内容」列写明的落点手工
重接（接线行极小，重接成本低于任何自动化手段）。这些行**没有**独立 category，
门禁不会替你抓它们——第 2 段是手册里唯一纯靠人工核对的一节。

| 接线点 | 类别 | 内容 |
|---|---|---|
| `packages/tui/src/routes/session/index.tsx:72` | opentui-adaptation（该文件整体归 0.9.19 适配） | `import { sessionEpilogueHost } from "../../host/presentation"`；基线这里是 `import { sessionEpilogue } from "../../util/presentation"`。**升级后若这行被上游改回 `util/presentation`，隔离就静默失效**——注意这**今天还看不出行为差别**：两个函数当前产出逐字节相同（基线 `593ec8a` 的 `util/presentation.ts:13` 本来就写着 `trace32-agent -s`，本次提取真正搬动的只有 3 行注释），所以回退不会让品牌或二进制名当场出错。隔离的价值是**结构性的**：`host/` 版是 fork 将来改文案（品牌行、resume hint 措辞）的落点，上游文件必须保持逐字节一致；接线一旦回退，后续任何品牌改动都会落在会被升级覆盖的上游文件里。`packages/tui/test/util/presentation.test.ts` 用源码级断言钉住这行 import（纯行为测试看不见它——那 217 个测试对这行回退全绿） |
| `packages/tui/src/component/logo.tsx:4` | fork-held | `import { logoImage } from "../logo-pixels"` |
| `packages/tui/src/app.tsx:89` | opentui-adaptation（0.9.19 适配文件里的 fork 品牌接线行） | `import { BRAND_NAME, BRAND_TERMINAL_PREFIX } from "./brand"`（前面带一行 fork 注释说明接线意图），四个终端标题位（`:467`/`:474` home 与默认标题、`:479` 会话标题、`:484` plugin 标题）据此取值：前两处 `safeTerminalTitle(renderer, BRAND_NAME)`，后两处 `` `${BRAND_TERMINAL_PREFIX} | ...` ``。基线 `593ec8a` 这里是四处 `renderer.setTerminalTitle("OpenCode")` / `` setTerminalTitle(`OC | ${...}`) `` 就地字面值。**升级后若这行 import 被上游重写覆盖，终端标题会静默退回 `OpenCode` / `OC | `**——而这正是 fork 改名时真实发生过的半迁移状态。`app.tsx` 的 manifest category 是 `opentui-adaptation`（该文件因 0.9.19 适配整体在清单里），所以门禁只保证这个文件「有差分且差分已登记」，**不检查这条接线行的内容**：升级把 import 换掉后文件仍有差分，门禁照常绿。真正的钉子是 `packages/tui/test/brand.test.ts` 的源码级断言（`from "./brand"`、`BRAND_NAME`、`BRAND_TERMINAL_PREFIX` 必须在位，且文件内不得出现 `"OpenCode"` / `` `OC | `` / `"ImindDebugger"`），CI 里会红——所以这条是手册行而非门禁规则 |
| `packages/tui/src/host/presentation.ts:2` | host | `import { BRAND_NAME, BRAND_VERSION } from "../brand"` |
| `packages/tui/src/util/presentation.ts:1` | upstream-identical | 上游文件，仍 import `../brand`（fork 改的是常量值，不是这个文件的形状）。注意 `upstream-identical` = 与**基线骨架**零 diff，该基线自带 fork 残留（`trace32-agent -s`），不代表与 opencode v1.19.5 逐字节相同——见第 1a 段 |
| `packages/opencode/src/cli/ui.ts:3-5` | opentui-adaptation（该文件相对基线的**唯一**差分） | `import { BRAND_NAME, BRAND_VERSION } from "./host/brand"` + 紧随的 `export { BRAND_NAME, BRAND_VERSION }`。基线这里就地写着 `export const BRAND_NAME = "SudoDebugger"` / `BRAND_VERSION = "0.1.0"`，fork 曾把值改成 `ImindDebugger`——现在字面值全部搬进 `cli/host/brand.ts`，上游文件只留接线行。**升级后若这两行被上游改回就地声明，品牌会静默退回 `SudoDebugger`**；`scripts/classify-fork-diff.test.ts` 钉住该文件不含任何品牌字面值且接线行在位 |
| `packages/opencode/src/index.ts` | prune-trim | import `cli/script-name.ts` 的 `SCRIPT_NAME` |
| `packages/opencode/src/cli/cmd/attach.ts` | prune-trim | 动态 import `cli/tui/plugin-host.ts` |
| `packages/opencode/src/config/plugin.ts` | prune-trim | import 本地 `./plugin-spec`（原 `@/plugin/shared` 已裁） |

`packages/tui/src/util/presentation.ts` 的 `sessionEpilogue` 在 fork 里已无
生产调用方（`scripts/reachability.test.ts` 把它钉成已知不可达候选）——保留是为
了与基线逐字节一致，升级时无需为它做任何事。

> **「逐字节一致」的基准是 fork 骨架，不是真正的 opencode v1.19.5。**
> `upstream-identical` 在本仓的含义是「与基线 `593ec8a` 无 diff」，而那个基线
> 本身是**带着 fork 残留**vendored 进来的骨架：`util/presentation.ts:13` 从基线
> 起就写着 `trace32-agent -s`（父仓的真实二进制名，不是上游的 `agent`）。所以
> 这个文件「与上游逐字节一致」严格说是**假的**——它与上游 v1.19.5 必然有差分，
> 只是那些差分在骨架入库前就已经存在、且早已被 fork 接受。门禁与测试钉住的是
> 「与骨架零 diff」，这仍然是有价值的不变量（升级时该文件不会被触碰），但别
> 把它读成「此文件与 opencode 上游逐字节相同」。
>
> **勿删：测试钉住它逐字节等于基线。** 这个文件是零引用死副本，
> `scripts/reachability.ts` 每次都把它列为不可达候选，但**不要**据此删它：
> `scripts/reachability.test.ts` 的「the reachability result on this repo is
> pinned」正向断言它必须出现在不可达候选里，删了文件该断言即红（已实测）。
> 另需知道：单删这个文件**不会**让 `bun scripts/classify-fork-diff.ts` 变红——
> 它没有 manifest entry，删掉后只是从 diff 里消失，门禁照常 exit 0；
> `classify()` 会把它判成 `upstream-identical`，所以那条
> 「util/presentation.ts is upstream-identical」测试也依然通过。
> 真正拦下删除的是上面那个可达性断言。它是「上游文件已恢复**基线**态」这一
> 不变量的活体证据，不是遗漏。

### 3. opentui 升级适配（category `opentui-adaptation`，16 条）

为用官方 `ImageRenderable` 直接显示 PNG logo，`@opentui/{core,keymap,solid}`
从 0.4.5 升到 0.9.19（两侧 catalog 同步：本仓根 + 消费方主仓根）。

**动作**：这 16 个文件**必须留在 fork 版**——每条差分都是 0.9.19 的破坏面修复，
回退到上游版会当场编译/运行失败。升级上游时把上游改动**重放**到 fork 版上，
不要整文件覆盖。下表逐点列出破坏面与落点（全部 TDD，测试 29 fail → 0）：

| # | 破坏面 | 落点文件 |
|---|---|---|
| 1 | **SyntaxStyle 需显式 resource owner**：`SyntaxStyle.fromTheme(rules)` → `fromTheme(rules, owner)`；`generateSyntax`/`generateSubtleSyntax` 加 owner 参数，调用方传 `renderer.nativeScene` | `packages/tui/src/theme/index.ts`、`packages/tui/src/context/theme.tsx`、`packages/tui/src/routes/session/index.tsx`（ReasoningPart） |
| 2 | **`setTerminalTitle` 走 native session control**：session 关闭后抛 `InvalidPhase (-19)`。`safeTerminalTitle`（try-catch 吞 InvalidPhase）包住它，`destroyRenderer` 与标题 effect/toggle 改用它 | `packages/tui/src/util/renderer.ts`、`packages/tui/src/app.tsx`；测试 `packages/tui/test/util/renderer.test.ts` |
| 3 | **全局 `requestAnimationFrame` polyfill 移除**：0.4.5 renderer 构造时注入 global，0.9.19 只留实例方法 → 改用 `renderer.requestAnimationFrame` | `packages/tui/src/feature-plugins/system/diff-viewer.tsx`、`packages/tui/src/feature-plugins/system/diff-viewer-file-tree.tsx`、`packages/tui/src/ui/dialog-select.tsx` |
| 4 | **keymap `useBindings` 注册路径变更**：0.4.5 同步 `registerLayer` → 0.9.19 响应式 `layers.replaceLayer` slot，测试 harness 的 registerLayer 拦截失效 → harness 改合并视图（拦截 Map + `keymap.getCommands()` 实时查询） | `packages/tui/test/cli/tui/diff-viewer.test.tsx` |
| 5 | **嵌套 box padding 累加**：inline detail 缩进 4 → 7 空格 → 重生成快照 | `packages/tui/test/cli/tui/__snapshots__/inline-tool-wrap-snapshot.test.tsx.snap` |
| 6 | **`FrameBufferRenderable.buffers()` 直访被拒**：logo 改用 `ImageRenderable`，半块实现退役 | 见第 4 段（`packages/tui/src/component/logo.tsx`，fork-held） |
| 7 | **退出时组件卸载清理与 epilogue 读取竞态**：`exitFn` 销毁前置 `exiting` 标志，epilogue `onCleanup` 仅 `!exiting` 时清空（退出销毁保留 epilogue，导航离开仍清） | `packages/tui/src/context/exit.tsx`（`Exit` 类型加 `exiting`）、`packages/tui/src/app.tsx`、`packages/tui/src/routes/session/index.tsx` |
| 8 | **typecheck 破坏面**（tsgo --noEmit；均非迁移 diff 引入，0.9.19 必暴露）：<br>· `TextareaRenderable.getLayoutNode()` 移除 → 删冗余 `markDirty()`（0.9.19 `insertText` 内部已 `requestRender`）<br>· `MarkdownProps.internalBlockMode` 移除 → 删该 prop（0.9.19 原生 markdown 默认按顶层块渲染，语义等价）<br>· `CliRendererConfig.useThread` 移除 → 测试 `createTestRenderer` 删该选项<br>· plugin `TuiConfigView` 的 `tui` 段是 `Record<string, unknown>`，静态无 `scroll_*` 键 → `getScrollAcceleration` 参数改 `ScrollConfig & Record<string, unknown>` 交集，保留字段访问类型 | `packages/tui/src/component/prompt/index.tsx`、`packages/tui/src/routes/session/index.tsx`、`packages/tui/test/no-model-connect-command.test.tsx`、`packages/tui/src/util/scroll.ts` |

16 条 = 12 个源文件（`packages/tui/src/` 11 个 + `packages/opencode/src/cli/ui.ts`）
+ 4 个测试/快照（`packages/tui/test/`）。表中路径与
`scripts/classification-manifest.json` 的键逐字一致，可直接 grep 核对。

`packages/opencode/src/cli/ui.ts` 是本段里**唯一不是 0.9.19 破坏面**的一条：它归这个
category 只因为它是「上游文件里的 fork 接线行」（见第 2 段），而非 opentui API 适配。
升级时按第 2 段那行核对，不要在本段的破坏面表里找它。

**未处理项**：solid-js peer 警告（0.9.19 要求 `^1.9.12`，agent-tui 根
`patchedDependencies` 钉 `solid-js@1.9.10`）目前仅警告未阻断，暂不处理；若后续
阻断需评估 patch 拷贝或升 solid-js。

### 4. fork 持有（category `fork-held`，6 条）

用户拍板豁免、明确保留 fork 版的文件。**动作**：升级时一律保留 fork 版，
**不要**用上游文件覆盖；上游若重命名/重构了其中某个文件，先裁决再合并。

| 文件 | 内容 |
|---|---|
| `packages/tui/src/logo.ts` | 仅保留背景脉冲用的 `go`/`marks`（首页 logo 已迁到 `logo-pixels.ts`） |
| `packages/tui/src/logo-pixels.ts` | 首页 logo 真彩色像素数据 `logoImage`（RGBA8 字节；生成脚本产物，**勿手改**） |
| `packages/tui/logo.png` | 首页 logo 的 PNG 源图（像素数据的唯一事实来源） |
| `packages/tui/scripts/generate-logo-pixels.py` | PIL 字体栅格化 → 保存 `logo.png` → BOX 降采样到终端格 → 生成 `src/logo-pixels.ts`。字标 `Imind`+`Debugger`（无空格、首字母大写、左蓝右橙双色），终端格 336×32 |
| `packages/tui/src/component/logo.tsx` | `ImageRenderable` 子类（`extend({ logo_image })`）把 `logoImage` 经 `NativeImage.fromRgba` 喂给官方图像渲染，`protocol="auto"`：支持 Kitty/Sixel 的终端显示真 PNG，其余回退 `blocks` 真彩色块字符（U+2580..U+259F）；`Logo({ width? })` 按请求宽度等比缩放 |
| `packages/tui/src/routes/home.tsx` | StartupStatus 环境变量 `T32_TUI_STATUS` → `TUI_STATUS`（默认 `~/.agent-tui/tui_status.json`）；logo 宽度 = `Math.floor(promptMaxWidth() * 0.618)`（黄金比例）；logo 与输入框之间 1 行间隔 box |

logo 相关历史结论（改这块前必读，避免重走弯路）：

- **`protocol` 必须 `auto`，不能硬编码 `blocks`**：blocks 回退对细笔画字标
  （笔画宽 1-2 像素）会糊成色块、无法辨认字形（已在源分辨率 168×16 下验证：
  decode 真 PNG 渲染同样是糊块，证明是协议固有限制而非数据问题）。
- **源分辨率 336×32**（从 168×16 提升）：字母笔画在真图像协议下才清晰可辨。
  改数据必须重跑生成脚本（`cd packages/tui && python3 scripts/generate-logo-pixels.py`），
  不手改 `logo-pixels.ts` / `logo.png`。
- **声明盒高必须用 fitted 公式，且 `cellAspectRatio` 要从 renderable 现取**：
  `renderSelf` 把 fitted 后的图像**居中**放置，按源图纵横比声明盒高会在墨水下方
  留空白带（实测 6 行盒 / 3 行墨水 / 空 3 行）。正确写法是
  `round(width / (srcW/srcH * aspect))`，其中 `aspect` 读
  `node()?.cellAspectRatio ?? 2` —— **不要硬编码 2**：2 只是无像素分辨率终端的
  回退值，在 cell 非 2:1 的终端上硬编码会重新引入空白带（`logo.tsx` 的注释与
  测试「logo box height tracks the renderable cellAspectRatio」都钉住这点）。
  测试「logo ink fills its box」从渲染树读实际节点高度断言 == fitted。残留的
  1 行是 Prompt 组件自身 `paddingTop`，非间隔。
- **logo 与输入框之间保留 1 行间隔**：fitted-height 修复后间距过近，`home.tsx`
  在两个盒之间加回 `<box height={1} flexShrink={0} />`。测试
  「home.tsx keeps a one-row spacer」读源码断言该间隔存在。

### 5. 整目录裁剪 + 裁剪连带（category `prune-trim`）

**动作**：**保持删除 / 保持裁剪态**。上游重新引入这些面时先裁决再收编，不要
默认收编；也不要因为「上游有」就把 fork 删掉的文件补回来。

#### 5a. 有 manifest entry 的裁剪连带（17 条，逐条可查）

| 文件 | 裁剪内容 |
|---|---|
| `packages/opencode/src/index.ts` | 命令面缩到 `attach`/`version`/`help`/`completion`；静态 import 只留 `AttachCommand`；`scriptName` 取自 `cli/script-name.ts` |
| `packages/opencode/src/cli/cmd/attach.ts` | 删非直连 HTTP/mini/replay 分支与 `ServerAuth` import；直连分支保留原样（动态 import `direct` / `layer` / `config/tui` / `plugin-host`） |
| `packages/opencode/src/cli/tui/direct.ts` | 直连运输层（fork 宿主核心）。相对基线只增不改协议：默认日志路径 `.trace32-agent` → `.agent-tui`、四处 `error` 监听防未捕获异常（`:51`/`:52`/`:53` 是 spawn 出的 stdin/stdout/stderr 三个流，`:70` 是 stderr 日志写流）、`childExited` 标志避免 cleanup 空等 2s、`rest_reply` 的 `id`/`status` 非有限数即丢帧（`NaN` 关联不上且 `new Response(body,{status:NaN})` 抛 RangeError）、导出 `child` 供测试。**spawn 行、帧循环、REST 关联表逻辑不动** |
| `packages/opencode/src/config/plugin.ts` | `@/plugin/shared` import 改本地 `./plugin-spec` |
| `packages/plugin/src/index.ts` | v1 服务端插件 API 面移除，只留 TUI 宿主消费的类型 |
| `packages/core/src/effect/app-node-builder.ts` | location service map 自动装配分支移除 |
| `packages/core/src/effect/app-node-platform.ts` | `requestExecutor`/`llmClient` 全局节点移除（llm 包已裁） |
| `packages/core/src/schema.ts` | schema 原语 re-export 移除（schema 包已裁） |
| `package.json` | workspaces 钉 6 包、catalog opentui 0.9.19、devDeps 裁剪 |
| `packages/core/package.json` | 依赖面缩到叶子子模块所需 |
| `packages/opencode/package.json` | 依赖/脚本面缩到直连宿主所需 |
| `packages/opencode/bunfig.toml` | `[test] preload` 段移除（`test/preload.ts` 已裁） |
| `packages/opencode/tsconfig.json` | `@test/*` path 映射移除（test 面已裁） |
| `packages/plugin/package.json` | exports/依赖缩到 TUI 宿主导出面 |
| `packages/sdk/js/package.json` | exports/依赖缩到 v2 生成码所需 |
| `packages/ui/package.json` | 构建面缩到音频资源所需 |
| `bun.lock` | lockfile 随 6 包 workspace + opentui 0.9.19 重生成 |

#### 5b. 结构性删除规则（3417 条，**无** manifest entry）

git 报告为 `D` 的**全部**路径由 `scripts/classify-fork-diff.ts` 的结构性规则
自动归 `prune-trim`，逐个列举不可维护（这条规则写在脚本头注释里，coordinator
2026-12-29 拍板）。清单只覆盖「有差异且未删除」（`A`/`M`）的文件。

按包的删除分布：

| 包 | 删除数 | 说明 |
|---|---|---|
| `packages/ui` | 1689 | 音频资产 90 个只留 5 个 mp3；components/v2/i18n/theme 等 377 个整段裁 |
| `packages/opencode` | 805 | `src/server/`、`src/plugin/`、`src/acp/`、`src/agent/`、`src/session/`、`src/tool/`、`src/provider/`、`src/account/` 等；`src/config/` 大部（`config.ts` / `v2-compat.ts`）；`cli/cmd/` 非保留命令（`uninstall` / `upgrade` / `web`）；`cli/tui/worker.ts`、`cli/tui/validate-session.ts`、`cli/effect-cmd.ts`；`test/` 面 |
| `packages/core` | 464 | `database/`、`plugin/`、`session/`、`github-copilot/`、`tool/`、`config/`、`v1/` 等 |
| `packages/llm`、`schema`、`protocol`、`server`、`codemode`、`http-recorder`、`effect-drizzle-sqlite`、`effect-sqlite-node`、`script` | 382 | **整包**从 workspaces 移除 |
| `packages/plugin`、`packages/sdk` | 61 | 只裁到 TUI 宿主 / v2 生成码所需 |
| `packages/tui` | 1 | `sst-env.d.ts`（TUI 包基本完整保留） |
| `patches/` | 15 | 上游 19 条 `patchedDependencies` 只留 5 条（`@npmcli/agent`、`@tanstack/virtual-core`、`solid-js@1.9.10`、`pacote`、`effect`），其余 14 个 patch 文件随被裁依赖一并删除 |

**怎么区分「有意裁剪」与「意外丢失」**：

1. 门禁 `bun scripts/classify-fork-diff.ts` 必须 exit 0——它保证**每一个**有差异
   的文件要么有 manifest entry，要么是被删的路径。它不会漏掉「未分类的修改」。
2. 意外丢失的信号是 `A`/`M` 状态，不是 `D`：
   ```bash
   git diff --name-status 593ec8a..HEAD | awk '$1 !~ /^D/'   # 应恰好等于清单条目（58 条去重后）
   ```
   任何出现在这里的**清单外**路径都该被门禁拦下（exit 1）。
3. 反向自查（怀疑某文件被误删时）：
   ```bash
   git diff --name-status 593ec8a..HEAD -- <路径>   # D = 有意裁剪；无输出 = 与基线骨架一致
   ```
4. 真删了上游文件想恢复：`git show 593ec8a:<路径> > <路径>`，然后**必须**把它加进
   manifest（否则门禁立刻 exit 1 提醒你分类）。

### 升级流程

1. 拉新版本树与本仓库 diff；
2. 把新版本每个差异文件按上面五段归类（拿不准就归 `prune-trim` 之外的类并写清
   note，让门禁与 review 兜住）；
3. **隔离层（第 1 段）与 fork 持有（第 4 段）整段保留 fork 版**，上游改动重放到
   fork 版上，不整文件覆盖；
4. **opentui 适配（第 3 段）逐点重放**——若新版本换了 opentui 版本，回到本段
   1..8 重新对表；
5. **裁剪面（第 5 段）保持删除**，上游重新引入先裁决；
6. 核对第 2 段的接线点还在（尤其 `routes/session/index.tsx` 的
   `host/presentation` import）；
7. 品牌 / logo / 脚本名按 `brand.ts` / `logo-pixels.ts`（+ `logo.png`）/
   `script-name.ts` 当前设定重放；
8. 回归全绿（`packages/tui` `tsgo --noEmit` 0 错；`packages/opencode` 的那条
   `mime-types` TS7016 是预存的，见「回归」节）+
   `bun scripts/classify-fork-diff.ts` exit 0 + 残留扫描零非白名单命中，
   再发新 tag。

> **已知不一致（升级前须知）**：根 `bunfig.toml` 的 `[test] root` 哨兵会把根目录
> 的 `bun test` / `bun test scripts/...` 挡掉（报 `Failed to scan non-existent root
> directory ... do-not-run-tests-from-root`）。门禁自带的 2 个测试文件因此要**从
> `scripts/` 目录内**跑：`cd scripts && bun test`。

## 回归

根 `bun test` 被 `bunfig.toml` 的 `[test] root` 哨兵故意挡掉（vendored 守门，
防止误从根目录整跑），测试按包跑：

```bash
cd packages/tui && bun test                        # 界面测试集
cd packages/opencode && bun test                   # 直连宿主测试（含 scriptName 门控）
cd packages/sdk/js && bun test                     # SDK 冒烟
cd tests && bun test direct-protocol.test.ts       # 直连线协议集成测试（stub 后端）
```

直连协议集成测试的 stub 后端在 `examples/stub-backend.ts`（最小 NDJSON 直连
后端：hello / server.connected / rest→rest_reply / 坏帧忽略 / 单帧异常回 500 /
quit 优雅退出）。

类型检查按包跑（`packages/tui` / `packages/opencode` 各有 `bun run typecheck`
= `tsgo --noEmit`）。**门槛只覆盖 `packages/tui`**，别把「包级 tsgo 0 错」读成
「全部包 0 错」：

```bash
cd packages/tui && bun run typecheck      # 预期 exit 0，0 错
cd packages/opencode && bun run typecheck # 预期 exit 2，恰好 1 条预存错误（见下）
```

> **`packages/opencode` 的那条预存错误（别去找它，不是本仓引入的）**：
> `../core/src/fs-util.ts(5,24): error TS7016: Could not find a declaration file
> for module 'mime-types'`，仅此一条，`tsgo` 因此 exit 2。
> 成因是 `packages/core/package.json` 依赖 `mime-types@3.0.2` 但没装
> `@types/mime-types`（该 `@types` 包在 `node_modules/.bun/` 里以传递依赖形式存在，
> 却没被 hoist 到根 `node_modules/@types/`，`packages/core` 也就看不见它）。
> `packages/core/src/fs-util.ts` 与基线 `593ec8a` **逐字节相同**（已 diff 核对），
> 基线树上同一个 `import { lookup } from "mime-types"` 报的是同源的 TS2307
> （模块完全解析不到）——即这条错误是**环境/依赖提升问题，早于本分支存在**，
> 不是 fork 改动引入的回归。要消掉它给 `packages/core` 补 `@types/mime-types`
> devDependency，但那是独立的一笔改动，别顺手塞进升级或品牌改动里。

构建闭包检查（**必须带 `--external`** 跳过仓库锁文件缺失的跨平台 `@opentui/core-*`
可选依赖；**必须用 `--outdir`**——入口图会产出音频/wasm 等多文件，`--outfile`
单文件形式会因多输出报错；裸 `bun build` 不加旗标会报解析失败，均属预期）：

```bash
bun build --target bun src/index.ts --outdir /tmp/agent-tui-build \
  --external "@opentui/core-darwin-*" --external "@opentui/core-linux-*" \
  --external "@opentui/core-win32-*" --cwd packages/opencode
# 预期：0 errors。这里**不写死 bundled 模块数**：那个数字没有任何清单或 git 命令
# 能复现，已两次过期（1400 → 1405 → 1406），且每次依赖 bump 都会再过期一次。
# 「0 errors」才是可机械核对的那一半。
```

## License

MIT —— 见 `LICENSE`（opencode 上游原样保留）。