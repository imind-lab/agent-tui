// 分类门禁测试（Task 1）：fork-vs-上游 判定的唯一事实来源。
//
// 契约来源：.superpowers/sdd/2026-12-29-agent-tui-host-isolation/task-1-brief.md
//   - classify(path, manifest) 按 manifest 返回 Category；manifest 无 entry 且
//     该 path 相对基线无 diff → "upstream-identical"；有 diff 无 entry → 报错。
//   - CLI 模式对 `git diff --name-only 593ec8a..HEAD` 的每个文件分类，
//     任何「有 diff 无 entry」exit 1（runFullScan 返回 0 表示全部已分类）。
//   - 导出面回归保护：基线 packages/tui/package.json 的全部 exports 键必须仍在。
//   - 类别一致性（consistency）：manifest 声称的 category 必须与 git 实际 diff
//     一致——upstream-identical 必须真的无 diff，其余四类必须真的有 diff。
//     清单是人工维护的，「有 entry 就过」会让一条撒谎的 entry 全程绿灯。
//
// 运行（agent-tui 根目录；根 bunfig 的 [test] root 守卫要求 ./ 前缀）：
//   bun test ./scripts/classify-fork-diff.test.ts
// 等价写法：`cd scripts && bun test`（在 scripts/ 里跑时根 bunfig 的 root 守卫
// 不生效，无需 ./ 前缀，且会连 reachability.test.ts 一起跑）。两种形式都成立，
// README 的「分类清单」一节记的是门禁 CLI，测试这两种跑法都记在这里。

import { expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  classify,
  loadManifest,
  manifestPathOf,
  packageJsonPathOf,
  parseNameStatusLine,
  repoRootOf,
  runFullScan,
  scanAll,
  tuiExportsRegression,
} from "./classify-fork-diff"

const manifest = loadManifest()

test("host/presentation.ts classifies as host", () => {
  // Task 2 起 fork 品牌逻辑的落点：host/presentation.ts（自上游 util/presentation.ts 搬出）。
  expect(classify("packages/tui/src/host/presentation.ts", manifest)).toBe("host")
})

test("util/presentation.ts is upstream-identical", () => {
  // 回归保护：这个上游文件必须逐字节与**基线骨架**一致——任何 fork 逻辑
  // 再被塞回这个上游文件，此断言即红（隔离重构的核心承诺）。
  // 注意措辞边界：基线 593ec8a 自带 fork 残留（该文件第 13 行从基线起就写着
  // `trace32-agent -s`），所以「upstream-identical」= 与骨架零 diff，
  // **不是**与真正的 opencode v1.19.5 逐字节相同。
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
  const src = readFileSync(fileURLToPath(new URL("../packages/opencode/src/cli/ui.ts", import.meta.url)), "utf8")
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

test("a changed file removed from the manifest is reported uncategorized", () => {
  // runFullScan() 的 exit 0 只是「没有未分类」的正向快照：scanAll 被重构成
  // 恒返回空 uncategorized 时它照样绿。这里反向钉住负向能力——从清单里抽掉
  // 一条**确有 diff**的 entry，该路径必须出现在 uncategorized 里。
  // packages/tui/src/util/renderer.ts 归 opentui-adaptation（0.9.19 真差分）。
  const path = "packages/tui/src/util/renderer.ts"
  expect(path in manifest).toBe(true)
  const stripped: typeof manifest = { ...manifest }
  delete stripped[path]
  const result = scanAll(stripped)
  expect(result.uncategorized).toContain(path)
})

test("every manifest entry's category agrees with the actual diff", () => {
  // 清单撒谎的门禁：scanAll 只看「有没有 entry」，从不问「声称的类别与 diff 是否
  // 相符」。把 packages/tui/src/util/renderer.ts（真 0.9.19 适配）改写成
  // {"category":"upstream-identical"} 并提交，旧门禁**全绿**——而升级手册的五段
  // 正是从这个字段派生的，于是一次「重新归档」就能让下一个升级覆盖掉 0.9.19
  // 的 safeTerminalTitle 修复，session 关闭时 setTerminalTitle 每次抛 InvalidPhase。
  //
  // 规则双向：upstream-identical 必须真的无 diff；host/fork-held/
  // opentui-adaptation/prune-trim 必须真的有 diff。
  const result = scanAll(manifest)
  expect(result.inconsistent).toEqual([])
})

test("an entry claiming upstream-identical for a file that HAS a diff is flagged", () => {
  // 上一条的负向能力证明：真的把一条 entry 撒谎成 upstream-identical，
  // scanAll 必须把它点名报出来（而不是折进 uncategorized 或默默放过）。
  const path = "packages/tui/src/util/renderer.ts"
  const lying = { ...manifest, [path]: { category: "upstream-identical" as const, note: "LIED" } }
  const result = scanAll(lying)
  expect(result.inconsistent.map((v) => v.path)).toContain(path)
  const hit = result.inconsistent.find((v) => v.path === path)!
  expect(hit.reason).toContain("upstream-identical")
})

test("an entry claiming a diff-carrying category for a file with NO diff is flagged", () => {
  // 镜像方向：packages/tui/src/util/error.ts 与基线逐字节一致且无 entry
  // （scanAll 里它是合法的 upstream-identical）；给它挂一条 host entry 就是撒谎。
  const path = "packages/tui/src/util/error.ts"
  expect(path in manifest).toBe(false)
  const lying = { ...manifest, [path]: { category: "host" as const, note: "LIED" } }
  const result = scanAll(lying)
  expect(result.inconsistent.map((v) => v.path)).toContain(path)
})

test("an upstream-identical entry for a path with no diff at all is legitimate", () => {
  // 边界：manifest 里可以有一条 upstream-identical entry 指向一个**根本不在
  // diff 里**的路径（例如已被删回上游态的文件）。这不是撒谎，不得报违规，
  // 也不得破坏 58/58 的对账。
  const path = "packages/tui/src/util/error.ts"
  const honest = { ...manifest, [path]: { category: "upstream-identical" as const, note: "已恢复上游态" } }
  const result = scanAll(honest)
  expect(result.inconsistent).toEqual([])
  expect(result.uncategorized).toEqual([])
})

// 重命名 / 复制行的路径解析。
//
// `git diff --name-status` 对重命名输出**两个**制表符分隔的字段：
// `R100\t<旧路径>\t<新路径>`。按「第一个制表符切一刀」解析会得到
// `旧路径\t新路径` 这个拼接串——它匹配不上清单里的任何键，于是重命名过的
// 文件被报成「未分类」，门禁 exit 1（幻影未分类）。仓里今天没有重命名，
// 所以是潜伏缺陷；而这恰恰是升级期最容易出现的改动形态。
//
// R/C 取**新**路径（文件现在住哪儿），其余状态取唯一的第二个字段。
test("R/C rename lines resolve to the new path, not the tab-joined pair", () => {
  expect(parseNameStatusLine("R100\tpackages/tui/src/old.ts\tpackages/tui/src/new.ts")).toEqual({
    status: "R100",
    path: "packages/tui/src/new.ts",
  })
  // 低相似度重命名同理。
  expect(parseNameStatusLine("R72\ta/b.ts\ta/c.ts").path).toBe("a/c.ts")
  // 复制行的新路径同样在最后一个字段。
  expect(parseNameStatusLine("C100\tsrc/orig.ts\tsrc/copy.ts").path).toBe("src/copy.ts")
  // 普通 A/M/D 仍是单一路径字段（不得被误伤）。
  expect(parseNameStatusLine("M\tpackages/tui/src/app.tsx").path).toBe("packages/tui/src/app.tsx")
  expect(parseNameStatusLine("A\tscripts/brand.ts").path).toBe("scripts/brand.ts")
  expect(parseNameStatusLine("D\tpackages/old/gone.ts").path).toBe("packages/old/gone.ts")
  // 路径本身含空格时不得被拆开（切分只按制表符，不按空白）。
  expect(parseNameStatusLine("R100\told file.ts\tnew file.ts").path).toBe("new file.ts")
  expect(parseNameStatusLine("M\tpackages/带 空格/中文.ts").path).toBe("packages/带 空格/中文.ts")
})

// 门禁的分类必须按**新路径**去清单里查。用一条真实形态的重命名行跑
// scanAll 的解析分支：旧实现在这里产出拼接串，清单查不到 → uncategorized。
test("a renamed file is categorized under its new path, not a phantom uncategorized", () => {
  const line = "R100\tpackages/tui/src/old.ts\tpackages/tui/src/new.ts"
  const parsed = parseNameStatusLine(line)
  expect(parsed.path).toBe("packages/tui/src/new.ts")
  // 关键负向断言：解析结果里不得再残留制表符（拼接串的特征）。
  expect(parsed.path).not.toContain("\t")
  // 清单里登记了新路径时，必须分类成功而不是落进 uncategorized。
  const manifest: typeof manifest = {
    "packages/tui/src/new.ts": { category: "host", note: "重命名后的落点" },
  }
  expect(classify("packages/tui/src/new.ts", manifest)).toBe("host")
  // 而旧实现产出的拼接串在清单里查不到，且它作为路径根本没有 diff——于是
  // scanAll 会把它当成「有差异却未分类」报出来（幻影未分类的来源）。
  // 注意不能断言 classify 抛错：拼接串无 diff，classify 会返回
  // upstream-identical 而不是抛。真正的幻影是 scanAll 的 uncategorized。
  const joined = "packages/tui/src/old.ts\tpackages/tui/src/new.ts"
  expect(joined in manifest).toBe(false)
  expect(scanAll(manifest).uncategorized).not.toContain(joined)
})

test("baseline tui package.json exports are all still exported", () => {
  // 回归保护：任何任务删了上游公共导出即红（spec 验收「导出面只增不减」）
  expect(tuiExportsRegression()).toBe(true)
})

// 路径构造必须容忍带空格 / 非 ASCII 的仓路径。
//
// `new URL(...).pathname` 会把路径**百分号编码**：仓被拷到 `/tmp/sp ace/` 时
// pathname 是 `/tmp/sp%20ace/scripts/...`，readFileSync 找不到这个文件，门禁
// 直接 ENOENT 崩掉（已实测复现）。用户完全可能把仓放在带空格或中文的目录里。
// `fileURLToPath` 才是 file: URL → 文件系统路径的正确转换。
//
// 这条测试必须**真的**踩到带空格的路径才有牙齿：只断言 existsSync(本仓路径)
// 在缺陷版本下照样为真（本仓路径没有空格，编码与否都一样），所以这里用
// mkdtemp 造一个带空格的目录，再让三个路径构造函数从那里出发。
test("manifest / repo-root / package.json paths survive a spaced repo path", () => {
  const spaced = mkdtempSync(join(tmpdir(), "sp ace "))
  try {
    // 在该目录下造出 scripts/classification-manifest.json 与 packages/tui/package.json，
    // 模拟「仓被放在带空格的目录里」。
    mkdirSync(join(spaced, "scripts"), { recursive: true })
    mkdirSync(join(spaced, "packages", "tui"), { recursive: true })
    writeFileSync(join(spaced, "scripts", "classification-manifest.json"), "{}")
    writeFileSync(join(spaced, "packages", "tui", "package.json"), "{}")
    // 假装本脚本就住在那个带空格的 scripts/ 目录里。
    const fakeMeta = new URL(`file://${encodeURI(spaced)}/scripts/classify-fork-diff.ts`)

    // 三个构造函数都必须还原出**磁盘上真实存在**的路径。
    // 用 .pathname 的实现会返回 `/tmp/sp%20ace/scripts/...`，existsSync 为假。
    expect(existsSync(manifestPathOf(fakeMeta))).toBe(true)
    expect(existsSync(packageJsonPathOf(fakeMeta))).toBe(true)
    expect(existsSync(repoRootOf(fakeMeta))).toBe(true)
    // 且构造出的路径本身不得残留百分号编码。
    expect(manifestPathOf(fakeMeta)).not.toContain("%20")
    expect(packageJsonPathOf(fakeMeta)).not.toContain("%20")
    expect(repoRootOf(fakeMeta)).not.toContain("%20")
    // 顺带钉住转换语义本身：file: URL 的 %20 必须还原成空格。
    expect(fileURLToPath(new URL("file:///tmp/sp%20ace/scripts/x.ts"))).toBe("/tmp/sp ace/scripts/x.ts")
    expect(new URL("file:///tmp/sp%20ace/scripts/x.ts").pathname).toBe("/tmp/sp%20ace/scripts/x.ts")
  } finally {
    rmSync(spaced, { recursive: true, force: true })
  }
})