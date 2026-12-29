// 分类门禁测试（Task 1）：fork-vs-上游 判定的唯一事实来源。
//
// 契约来源：.superpowers/sdd/2026-12-29-agent-tui-host-isolation/task-1-brief.md
//   - classify(path, manifest) 按 manifest 返回 Category；manifest 无 entry 且
//     该 path 相对基线无 diff → "upstream-identical"；有 diff 无 entry → 报错。
//   - CLI 模式对 `git diff --name-only 593ec8a..HEAD` 的每个文件分类，
//     任何「有 diff 无 entry」exit 1（runFullScan 返回 0 表示全部已分类）。
//   - 导出面回归保护：基线 packages/tui/package.json 的全部 exports 键必须仍在。
//
// 运行（agent-tui 根目录；根 bunfig 的 [test] root 守卫要求 ./ 前缀）：
//   bun test ./scripts/classify-fork-diff.test.ts

import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { classify, loadManifest, runFullScan, tuiExportsRegression } from "./classify-fork-diff"

const manifest = loadManifest()

test("host/presentation.ts classifies as host", () => {
  // Task 2 起 fork 品牌逻辑的落点：host/presentation.ts（自上游 util/presentation.ts 搬出）。
  expect(classify("packages/tui/src/host/presentation.ts", manifest)).toBe("host")
})

test("util/presentation.ts is upstream-identical", () => {
  // 回归保护：上游 presentation.ts 必须逐字节与基线一致——任何 fork 逻辑
  // 再被塞回这个上游文件，此断言即红（隔离重构的核心承诺）。
  expect(classify("packages/tui/src/util/presentation.ts", manifest)).toBe("upstream-identical")
})

test("cli/host/brand.ts classifies as host", () => {
  // opencode CLI 侧品牌常量的落点（自上游 cli/ui.ts 搬出）。
  expect(classify("packages/opencode/src/cli/host/brand.ts", manifest)).toBe("host")
})

test("cli/ui.ts carries no fork brand literal, only a wiring line", () => {
  // 回归保护（与 util/presentation.ts 那条同源，但形式不同）：
  // cli/ui.ts 是上游文件，**必须**留一条 import/re-export 接线行才能把
  // host/brand.ts 的常量喂给既有导入方（`from "./cli/ui"` 的面不能破），
  // 所以它不可能是 upstream-identical——它**必然**与基线有 diff。
  //
  // 真正要钉住的不变量是「品牌字面值不再住在这个上游文件里」：
  //   基线第 5 行是 `export const BRAND_NAME = "SudoDebugger"`，fork 曾就地
  //   把它改成 "ImindDebugger"——那正是「fork 逻辑渗进上游文件内部」的违规。
  //   现在文件里不得再出现任何品牌字面值，只允许 re-export 的名字。
  const src = readFileSync(
    new URL("../packages/opencode/src/cli/ui.ts", import.meta.url).pathname,
    "utf8",
  )
  // 不得再声明品牌常量（`= "..."` 形式），只能 re-export 名字
  expect(/export const BRAND_NAME\s*=/.test(src)).toBe(false)
  expect(/export const BRAND_VERSION\s*=/.test(src)).toBe(false)
  // 不得出现任何品牌字面值（fork 的或上游的）
  expect(src).not.toContain("ImindDebugger")
  expect(src).not.toContain("SudoDebugger")
  // 接线行必须在，否则 host/brand.ts 的常量到不了导入方
  expect(src).toContain('from "./host/brand"')
  expect(src).toContain("export { BRAND_NAME, BRAND_VERSION }")
})

test("home.tsx is fork-held", () => {
  expect(classify("packages/tui/src/routes/home.tsx", manifest)).toBe("fork-held")
})

test("app.tsx is opentui-adaptation", () => {
  expect(classify("packages/tui/src/app.tsx", manifest)).toBe("opentui-adaptation")
})

test("opencode index.ts is prune-trim", () => {
  expect(classify("packages/opencode/src/index.ts", manifest)).toBe("prune-trim")
})

test("a file with no diff classifies as upstream-identical", () => {
  // packages/tui/src/util/error.ts has no fork diff
  expect(classify("packages/tui/src/util/error.ts", manifest)).toBe("upstream-identical")
})

test("classify throws for a changed file missing from the manifest", () => {
  // packages/tui/src/util/renderer.ts has a fork diff (0.9.19 safeTerminalTitle)
  // but no manifest entry
  expect(() => classify("packages/tui/src/util/renderer.ts", {})).toThrow()
})

test("every file with a diff is categorized (no unclassified)", () => {
  // runs the full scan; fails if any changed file lacks a manifest entry
  expect(runFullScan()).toBe(0)
})

test("baseline tui package.json exports are all still exported", () => {
  // 回归保护：任何任务删了上游公共导出即红（spec 验收「导出面只增不减」）
  expect(tuiExportsRegression()).toBe(true)
})