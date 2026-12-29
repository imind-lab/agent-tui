# agent-tui

独立 TUI（终端界面）库：**opencode v1.19.5 的 fork / 提取**（MIT，见 `LICENSE`），
把 opencode TUI 的界面本体与「直连宿主」（NDJSON 直连运输层）收敛为可独立复用的
6 包 workspace。内部包名保留 `@opencode-ai/*` 不变；品牌为
`ImindDebugger 0.1.0`（`packages/tui/src/brand.ts`，可随仓改）。

> 本仓库不是 opencode 的完整发行版：服务端、桌面端、Web 端等非 TUI 运行路径已
> 裁剪，`attach` 只支持直连模式。上游基线、全部改动面与升级流程见「升级手册」。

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
升级时把新版本树与本仓库 diff，逐文件对照下列清单——这是相对上游的**全部**
改动面；清单外的文件应保持与上游逐字节一致。

### packages/tui（编辑面）

| 文件 | 相对上游的改动 |
|---|---|
| `src/logo.ts` | 仅保留背景脉冲用的 `go`/`marks`（首页 logo 已迁到 `src/logo-pixels.ts`，不再在此文件） |
| `src/logo-pixels.ts` | **新增**：首页 logo 的真彩色像素数据 `logoImage`（RGBA8 字节，`scripts/generate-logo-pixels.py` 从 logo PNG 降采样生成；勿手改） |
| `logo.png` | **新增**：首页 logo 的 PNG 源图（`scripts/generate-logo-pixels.py` 生成；像素数据的唯一事实来源） |
| `src/component/logo.tsx` | 渲染改为 `ImageRenderable` 子类（`extend({ logo_image })`）把 `logoImage`（RGBA8）经 `NativeImage.fromRgba` 喂给官方图像渲染，`protocol="auto"`：支持图形协议的终端（Kitty/Sixel）显示真 PNG，不支持的回退 `blocks` 真彩色块字符（U+2580..U+259F）；`Logo({ width? })` 按请求宽度等比缩放。0.9.19 前的 `FrameBufferRenderable` 半块实现已退役 |
| `scripts/generate-logo-pixels.py` | **新增**：PIL 字体栅格化 → 保存 `logo.png` → BOX 降采样到终端格 → 生成 `src/logo-pixels.ts`。字标 `Imind`+`Debugger`（无空格、首字母大写、左蓝右橙双色），终端格 336×32（2026-12-28 从 168×16 提升以解决模糊） |
| `src/brand.ts` | `BRAND_NAME = "ImindDebugger"` / `BRAND_VERSION = "0.1.0"`；注释注明 fork 来源 |
| `src/routes/home.tsx` | StartupStatus：环境变量 `T32_TUI_STATUS` → `TUI_STATUS`；默认状态文件 `~/.agent-tui/tui_status.json`；删除 preflight 引用注释；logo 预留块高度 4 → 8（容纳图片 logo 的 8 个单元格行）；logo 宽度 = `Math.floor(promptMaxWidth() * 0.618)`（输入框宽度的 61.8%，黄金比例，2026-12-28）；logo 与输入框间距 = 1 行间隔 box（2026-12-28：fitted-height 修复后加回） |
| `src/host/presentation.ts` | **新增**：会话续接提示 `sessionEpilogueHost`（品牌逻辑落点，resume hint 指向 `trace32-agent -s <id>`）；`src/util/presentation.ts` 恢复与上游逐字节一致，`src/routes/session/index.tsx` 改 import 此文件 |
| `test/brand.test.ts`、`test/component/logo.test.tsx` | **新增**：钉住品牌常量、logo 像素数据形状与首页真彩色渲染 |
| `test/app-lifecycle.test.tsx`、`test/util/presentation.test.ts` | 随上述文案同步 |

### packages/opencode（编辑面）

| 文件 | 相对上游的改动 |
|---|---|
| `src/index.ts` | 命令集收敛为 `attach`/`version`/`help`/`completion`；`scriptName` 取自 `cli/script-name.ts`；静态 import 只留 `AttachCommand` |
| `src/cli/script-name.ts` | **新增**：`SCRIPT_NAME = "agent-tui"` 与 `SCRIPT_NAME_PREFIX` 的唯一事实来源（yargs 装配与 `show()` gate 同源，防双前缀） |
| `src/cli/cmd/attach.ts` | 删非直连 HTTP/mini/replay 分支与 `ServerAuth` import；直连分支保留原样（动态 import `direct` / `layer` / `config/tui` / `plugin-host`） |
| `src/cli/tui/validate-session.ts` | **删除**（唯一调用方在已删分支） |
| `src/cli/tui/direct.ts` | 仅注释与默认日志路径（`.agent-tui`）；spawn 行、帧循环、REST 关联表等逻辑不动 |
| `src/cli/tui/plugin-host.ts` | **新增**：no-op 插件宿主（替代已删 `@/plugin/tui/runtime` 动态 import），签名不变 |
| `src/cli/ui.ts` | `BRAND_NAME` / `BRAND_VERSION` 同步 `ImindDebugger` / `0.1.0` |
| `src/config/plugin.ts` | `@/plugin/shared` import 改本地 `./plugin-spec`（shared 已随裁剪删除） |

### 整目录裁剪（升级时保持删除，若上游重新引入先裁决再收编）

`src/server/`、`src/plugin/`、`src/acp/`、`src/provider/`、`src/account/`、
`src/agent/`、`src/session/`、`src/config/` 大部（`config.ts` / `v2-compat.ts` 等）、
`cli/cmd/` 非保留命令（`uninstall` / `upgrade` / `web` 等）、`cli/tui/worker.ts`、
`cli/effect-cmd.ts`。

### opentui 0.4.5 → 0.9.19 升级（2026-12-28，随 PNG logo 改造）

为用官方 `ImageRenderable` 直接显示 PNG logo，`@opentui/{core,keymap,solid}`
从 0.4.5 升到 0.9.19（两侧 catalog 同步：本仓根 + 消费方主仓根）。升级暴露的
破坏面及修复（全部 TDD，测试 29 fail → 0）：

1. **SyntaxStyle 需显式 resource owner**：`SyntaxStyle.fromTheme(rules)` →
   `fromTheme(rules, owner)`。`generateSyntax`/`generateSubtleSyntax` 加 owner
   参数，调用方传 `renderer.nativeScene`（`theme/index.ts`、`context/theme.tsx`、
   `routes/session/index.tsx` ReasoningPart）。
2. **`setTerminalTitle` 走 native session control**：session 关闭后抛
   `InvalidPhase (-19)`。`util/renderer.ts` 新增 `safeTerminalTitle`（try-catch
   吞 InvalidPhase），`destroyRenderer` 与 `app.tsx` 标题 effect/toggle 改用它。
3. **全局 `requestAnimationFrame` polyfill 移除**：0.4.5 renderer 构造时注入
   global，0.9.19 只留实例方法。`diff-viewer.tsx` / `dialog-select.tsx` /
   `diff-viewer-file-tree.tsx` 改用 `renderer.requestAnimationFrame`。
4. **keymap `useBindings` 注册路径变更**：0.4.5 同步 `registerLayer` → 0.9.19
   响应式 `layers.replaceLayer` slot，测试 harness 的 registerLayer 拦截失效。
   `diff-viewer.test.tsx` harness 改合并视图（拦截 Map + `keymap.getCommands()`
   实时查询）。
5. **嵌套 box padding 累加**：inline detail 缩进 4 → 7 空格，更新
   `inline-tool-wrap-snapshot` 快照。
6. **`FrameBufferRenderable.buffers()` 直访被拒**：logo 改用 `ImageRenderable`
   （见上表 `src/component/logo.tsx`），半块实现退役。
7. **退出时组件卸载清理与 epilogue 读取竞态**：`app.tsx` 的 `exitFn` 销毁前置
   `exiting` 标志，`routes/session/index.tsx` 的 epilogue `onCleanup` 仅
   `!exiting` 时清空（退出销毁保留 epilogue，导航离开仍清）。
8. **typecheck 破坏面**（tsgo --noEmit，均非迁移 diff 引入、0.9.19 必暴露）：
   - `TextareaRenderable.getLayoutNode()` 移除 → `prompt/index.tsx` 删冗余
     `markDirty()` 调用（0.9.19 `insertText` 内部已 `requestRender`）。
   - `MarkdownProps.internalBlockMode` 移除 → `routes/session/index.tsx` 删该
     prop（0.9.19 原生 markdown 引擎默认按顶层块渲染，语义等价）。
   - `CliRendererConfig.useThread` 移除 → 测试 `createTestRenderer` 删该选项。
   - plugin `TuiConfigView` 的 `tui` 段是 `Record<string, unknown>`，静态无
     `scroll_*` 键 → `util/scroll.ts` `getScrollAcceleration` 参数改
     `ScrollConfig & Record<string, unknown>` 交集，保留字段访问类型。

**未处理项**：solid-js peer 警告（0.9.19 要求 `^1.9.12`，agent-tui 根
`patchedDependencies` 钉 `solid-js@1.9.10`）目前仅警告未阻断，暂不处理；若后续
阻断需评估 patch 拷贝或升 solid-js。

**logo 协议修正（2026-12-28 排查）**：初版 `logo.tsx` 硬编码 `protocol="blocks"`，
导致即使终端支持 Kitty/Sixel 图形协议也强制走块字符回退——而 blocks 回退对细笔画
字标（IMINDDEBUGER 笔画宽 1-2 像素）会糊成色块、无法辨认字形（已在源分辨率 168×16
下验证：decode 真 PNG 渲染同样是糊块，证明是 blocks 协议固有限制而非数据问题）。
修正为 `protocol="auto"`：支持图形协议的终端显示真 PNG，不支持的回退 blocks。
数据源（`logo-pixels.ts` ↔ `logo.png`）逐字节一致，无问题。

**logo 文字 / 分辨率 / 间距调整（2026-12-28，用户三点反馈）**：
1. **模糊**：源图终端格从 168×16 提升到 **336×32**（`generate-logo-pixels.py` 的
   `COLS`/`HEIGHT`），字母笔画在真图像协议下清晰可辨；blocks 回退仍糊（协议固有限制，
   与源图分辨率无关）。`logo.png` / `logo-pixels.ts` 已重新生成（43008 字节数据）。
2. **文字**：字标从 `IMIND`+`DEBUGER`（全大写、中间留 0.35×字号空格）改为
   **`Imind`+`Debugger`**（首字母大写、`GAP_RATIO=0` 无空格），双色保留（Imind 蓝 /
   Debugger 橙）。
3. **间距**：`home.tsx` 移除 logo 与输入框之间的 `height={1}` 间隔 box 及外层
   `paddingTop={1}`，间距减到 **0**（logo 紧贴输入框；输入框内部文字间距由 Prompt
   组件自身的 `paddingTop` 保留，不受影响）。

**logo 间距根因修正（2026-12-28，用户反馈「依然有很大间距」）**：
上述 padding 改动未消掉间距，真实根因在 `logo.tsx`：`Logo` 声明盒高按**源图纵横比**
算（`round(width * srcH / srcW)`），但 `ImageRenderable.getFittedSize` 在
`cellAspectRatio=2`（无像素分辨率终端的回退值）下把图像 fitted 成更矮的盒，
`renderSelf` 又将图像**居中**放置 → 盒比图高时墨水下方留空白带（实测 6 行盒 /
3 行墨水 / 空 3 行）。修正：声明盒高改为与 `getFittedSize` 一致的 fitted 公式
`round(width / (srcW/srcH * 2))`，盒内无空白带；残留的 1 行是 Prompt 组件自身
`paddingTop`（输入框内部边距，非 logo 与输入框间隔）。测试
`test/component/logo.test.tsx` 新增「logo ink fills its box」从渲染树读实际节点
高度断言 == fitted。

**间距回调（2026-12-28，用户反馈「距离又太近了」）**：fitted-height 修复后间距
过近，`home.tsx` 在 logo 盒与 prompt 盒之间加回 `<box height={1} flexShrink={0} />`
间隔（1 行）。测试「home.tsx keeps a one-row spacer」读源码断言该间隔存在。

### 升级流程

1. 拉新版本树与本仓库 diff，逐文件对照上表；
2. 直连层（`direct.ts`、`attach.ts` 直连分支、`plugin-host.ts`）行为保持；
3. 品牌 / logo / 脚本名按 `brand.ts` / `logo-pixels.ts`（+ `logo.png`）/ `script-name.ts` 当前设定重放；
4. 回归（见下）全绿 + 残留扫描零非白名单命中，再发新 tag。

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

构建闭包检查（**必须带 `--external`** 跳过仓库锁文件缺失的跨平台 `@opentui/core-*`
可选依赖；**必须用 `--outdir`**——入口图会产出音频/wasm 等多文件，`--outfile`
单文件形式会因多输出报错；裸 `bun build` 不加旗标会报解析失败，均属预期）：

```bash
bun build --target bun src/index.ts --outdir /tmp/agent-tui-build \
  --external "@opentui/core-darwin-*" --external "@opentui/core-linux-*" \
  --external "@opentui/core-win32-*" --cwd packages/opencode
# 预期：Bundled 1400 modules, 0 errors
```

## License

MIT —— 见 `LICENSE`（opencode 上游原样保留）。