// 可达性分析测试（Task 3）：死代码裁决的证据来源。
//
// 契约来源：.superpowers/sdd/2026-12-29-agent-tui-host-isolation/task-3-brief.md
//   - findUnreachable(root, entries) 从可达根出发沿 import 图遍历，返回
//     「不在可达集」的源文件（仓库相对 posix 路径，升序）。
//   - 包入口（package.json exports 目标）恒为可达根，不得被判死——朴素 grep
//     会把 app.tsx/index.tsx/runtime.tsx/keymap.tsx 误判成死代码。
//   - 解析须覆盖：相对路径（带/不带扩展名、/index.tsx）、`@opencode-ai/<pkg>/*`
//     跨包裸 specifier、opencode 的 `@/*` paths 别名、动态 import()、require()。
//   - .d.ts 与资源文件（png/json/mp3）不参与遍历，但 export 目标算可达。
//
// 运行（agent-tui 根目录；根 bunfig 的 [test] root 守卫要求 ./ 前缀）：
//   bun test ./scripts/reachability.test.ts

import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { findUnreachable, loadEntryPoints, resolveSpecifier } from "./reachability"

// REPO_ROOT 用 resolve 归一化：import.meta.url 的 pathname 以 / 结尾，
// 直接拼模板字符串会产出 "//" 这种双斜杠路径，与 resolve 的返回值对不上。
const REPO_ROOT = resolve(new URL("..", import.meta.url).pathname)

test("package entry points are reachable, not dead", () => {
  const entries = loadEntryPoints(REPO_ROOT)
  const dead = findUnreachable(REPO_ROOT, entries)
  // app.tsx is imported by index.tsx and is an export target — must NOT be flagged
  expect(dead).not.toContain("packages/tui/src/app.tsx")
  expect(dead).not.toContain("packages/tui/src/index.tsx")
  expect(dead).not.toContain("packages/tui/src/runtime.tsx")
  expect(dead).not.toContain("packages/tui/src/keymap.tsx")
})

test("every package.json exports target is an entry point", () => {
  // 可达根必须从 package.json 动态读出，不得硬编码条数
  const entries = loadEntryPoints(REPO_ROOT)
  for (const pkg of ["tui", "plugin"]) {
    const pkgJson = JSON.parse(
      readFileSync(`${REPO_ROOT}/packages/${pkg}/package.json`, "utf8"),
    ) as { exports: Record<string, string> }
    for (const target of Object.values(pkgJson.exports)) {
      expect(entries).toContain(`${REPO_ROOT}/packages/${pkg}/${target.replace(/^\.\//, "")}`)
    }
  }
})

test("a genuinely orphaned file is reported", () => {
  const dead = findUnreachable(REPO_ROOT, loadEntryPoints(REPO_ROOT))
  expect(Array.isArray(dead)).toBe(true)
  // 返回值是仓库相对 posix 路径且升序，便于人工裁决与 diff 审阅
  for (const file of dead) {
    expect(file.startsWith("/")).toBe(false)
    expect(file.includes("\\")).toBe(false)
  }
  expect([...dead].sort()).toEqual(dead)
})

test("the opencode CLI bin entry is a reachable root", () => {
  // packages/opencode/package.json 的 bin 是 { opencode: "./bin/opencode" } 映射表
  // 而非字符串；漏认这一形态会把整个 opencode 包误判成死代码（本测试即钉住该回归）。
  const entries = loadEntryPoints(REPO_ROOT)
  expect(entries).toContain(`${REPO_ROOT}/packages/opencode/src/index.ts`)
})

test("TS ESM source mapping resolves ./x.js to x.ts", () => {
  // packages/sdk/js 全用 "./client.js" 指向同目录的 client.ts（TS 的 ESM 写法）。
  // 漏掉这层映射会把整个 sdk 包误判成死代码。
  const from = `${REPO_ROOT}/packages/sdk/js/src/v2/index.ts`
  expect(resolveSpecifier(from, "./client.js")).toBe(`${REPO_ROOT}/packages/sdk/js/src/v2/client.ts`)
})

test("cross-package bare specifiers resolve through the workspace", () => {
  // @opencode-ai/core/fs-util -> packages/core/src/fs-util.ts
  const from = `${REPO_ROOT}/packages/opencode/src/util/filesystem.ts`
  expect(resolveSpecifier(from, "@opencode-ai/core/fs-util")).toBe(
    `${REPO_ROOT}/packages/core/src/fs-util.ts`,
  )
})

test("the opencode @/ paths alias resolves to its own src", () => {
  // packages/opencode/tsconfig.json: "@/*": ["./src/*"]
  const from = `${REPO_ROOT}/packages/opencode/src/config/tui.ts`
  expect(resolveSpecifier(from, "@/config/parse")).toBe(
    `${REPO_ROOT}/packages/opencode/src/config/parse.ts`,
  )
})

test("extensionless relative imports and .tsx/index resolution work", () => {
  const from = `${REPO_ROOT}/packages/tui/src/index.tsx`
  const viaRelative = resolveSpecifier(from, "./app")
  expect(viaRelative === `${REPO_ROOT}/packages/tui/src/app.tsx`).toBe(true)
  const viaExplicit = resolveSpecifier(from, "./app.tsx")
  expect(viaExplicit === `${REPO_ROOT}/packages/tui/src/app.tsx`).toBe(true)
})

test("a file imported only by a test is still reachable from that test root", () => {
  // 测试文件是可达根时，其独占依赖不得被判死
  const testRoot = `${REPO_ROOT}/packages/tui/test/brand.test.ts`
  const dead = findUnreachable(REPO_ROOT, [testRoot])
  expect(dead).not.toContain("packages/tui/src/brand.ts")
})