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
import { classify, loadManifest, runFullScan, tuiExportsRegression } from "./classify-fork-diff"

const manifest = loadManifest()

test("presentation.ts classifies as host", () => {
  expect(classify("packages/tui/src/util/presentation.ts", manifest)).toBe("host")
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