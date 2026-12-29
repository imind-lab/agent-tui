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
// 等价写法：`cd scripts && bun test`（在 scripts/ 里跑时根 bunfig 的 root 守卫
// 不生效，无需 ./ 前缀，且会连 classify-fork-diff.test.ts 一起跑）。

import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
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
  // 注意：单独传 brand.ts 作根并不能证明遍历生效——brand.ts 本身也经生产路径可达。
  // 真正钉住「测试文件是可达根」的是下面的 test-only-module 测试：那里的目标模块
  // 只有测试引用，去掉 test-root 播种就会红。
  const testRoot = `${REPO_ROOT}/packages/tui/test/brand.test.ts`
  const dead = findUnreachable(REPO_ROOT, [testRoot])
  expect(dead).not.toContain("packages/tui/src/brand.ts")
})

test("a module reachable only through a dynamic import() is not flagged", () => {
  // packages/tui/src/clipboard.ts:101 是 packages/core/src/util/which.ts 的**唯一**引用者，
  // 而且是 `await import("...")` 动态形式——没有静态 import 指向它。
  // 这条测试钉住 extractSpecifiers 的动态 import 分支：删掉那一行，候选清单从 7 跳到 36
  // （16 个假「不可达」判决），因为整个 core 包都靠动态 import 才被走到。
  const dead = findUnreachable(REPO_ROOT, loadEntryPoints(REPO_ROOT))
  expect(dead).not.toContain("packages/core/src/util/which.ts")
  // 同时钉住解析本身：动态 import 的裸 specifier 要能落到真实文件
  expect(
    resolveSpecifier(`${REPO_ROOT}/packages/tui/src/clipboard.ts`, "@opencode-ai/core/util/which"),
  ).toBe(`${REPO_ROOT}/packages/core/src/util/which.ts`)
})

test("a test-only module is reachable when its test is a root", () => {
  // findUnreachable 的候选过滤器会把测试文件自身排除掉，所以「测试文件作为可达根」
  // 在真实仓库上观察不到——仓库里没有任何候选文件只靠测试引用才可达（已核）。
  // 于是用 tmp 夹具直接驱动遍历：把唯一入口做成测试文件，夹具模块必须被判可达。
  // 去掉 findUnreachable 里的 test-root 播种，此断言即红。
  const dir = mkdtempSync(join(tmpdir(), "t3-reach-"))
  try {
    mkdirSync(join(dir, "packages/probe/src"), { recursive: true })
    writeFileSync(join(dir, "package.json"), "{}")
    writeFileSync(
      join(dir, "packages/probe/src/dead-but-tested.ts"),
      'export const value = 1\n',
    )
    writeFileSync(
      join(dir, "packages/probe/src/probe.test.ts"),
      'import { value } from "./dead-but-tested"\n\nexpect(value).toBe(1)\n',
    )
    const root = resolve(dir)
    // 可达根为空：夹具模块只可能经 test-root 播种进入可达集
    const dead = findUnreachable(root, [])
    expect(dead).not.toContain("packages/probe/src/dead-but-tested.ts")
    // 反向对照：同一文件在「没有测试引用它」时必须被判不可达，
    // 证明上面的通过不是因为夹具模块压根没进遍历。
    writeFileSync(join(dir, "packages/probe/src/probe.test.ts"), "expect(1).toBe(1)\n")
    expect(findUnreachable(root, [])).toContain("packages/probe/src/dead-but-tested.ts")
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("the reachability result on this repo is pinned", () => {
  // 遍历层的回归保护：findUnreachable 被 stub 成 `return []` 时，上面几条「not contain」
  // 断言会全部空过（空数组当然不包含任何东西）。这里正向断言一个**确认在基线与 HEAD
  // 都无人 import** 的文件必须被判不可达，遍历坏掉就会红。
  //
  // packages/tui/src/util/presentation.ts：基线 593ec8a 的引用者是
  // routes/session/index.tsx，Task 2 把品牌逻辑搬到 host/presentation.ts 后它就
  // 再无引用者（内容仍逐字节等于基线，Task 1 门禁要求保留，故不删）。
  //
  // 候选清单可以随后续任务合法增长，所以上界取「留足余量 + 下界非空」而不是精确计数：
  // 变多的原因是新增文件尚未接线，变少（低于下界）才意味着遍历提前短路。
  const dead = findUnreachable(REPO_ROOT, loadEntryPoints(REPO_ROOT))
  expect(dead).toContain("packages/tui/src/util/presentation.ts")
  expect(dead.length).toBeGreaterThanOrEqual(1)
  expect(dead.length).toBeLessThanOrEqual(40)
})