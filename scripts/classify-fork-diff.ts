// 分类门禁（Task 1）：fork-vs-上游 判定的唯一事实来源。
//
// 契约来源：.superpowers/sdd/2026-12-29-agent-tui-host-isolation/task-1-brief.md
//   消费 `git diff --numstat 593ec8a..HEAD`（在 agent-tui 仓内跑）+
//   scripts/classification-manifest.json（人工维护的分类表）。
//   CLI 模式 `bun scripts/classify-fork-diff.ts`：对全部有差异的文件跑分类，
//   任何文件落在「未分类却有差异」即 exit 1。
//
// 结构性规则（coordinator 2026-12-29 拍板）：任何 git 报告为 D（删除）的路径
// 自动归 prune-trim，无需 manifest entry——裁剪删除面 3400+ 文件，逐个列举
// 不可维护。manifest 只覆盖「有差异且未删除」（A/M）的文件。
//
// 分类语义：
//   upstream-identical  相对**基线**无差异
//   host                fork 品牌/宿主代码（含 fork 自有测试）
//   fork-held           用户拍板豁免、保留 fork 版的文件
//   opentui-adaptation  opentui 0.9.19 API 适配，必须留在上游文件内
//   prune-trim          裁剪连带（删除自动归此类；修改需 manifest entry）
//
// **「基线」不等于「上游」**：比较基准是骨架 commit 593ec8a，而它是**带着 fork
// 残留** vendored 进来的（例：packages/tui/src/util/presentation.ts 从基线起就
// 写着 `trace32-agent -s`，真正的 opencode v1.19.5 不会有这一行）。所以
// upstream-identical 的准确含义是「与 fork 骨架零 diff」，**不是**「与 opencode
// 上游逐字节相同」。这仍是有用的不变量（升级时这些文件不会被触碰），但读成后者
// 会在升级时得出错误结论。README 升级手册第 1a 段有同一处措辞收紧。
//
// 门禁抓两件事（都 exit 1）：
//   1. uncategorized —— 有差异却没有任何 manifest entry 的文件；
//   2. inconsistent   —— 有 entry 但声称的 category 与 git 实际 diff 矛盾
//      （upstream-identical 却有 diff，或其余四类却无 diff）。清单是人工维护的，
//      只看「有没有 entry」会让一条撒谎的 entry 全程绿灯，而升级手册五段是
//      从这个字段派生的——撒谎的归类会直接误导下一次升级。

import { readFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

export const BASELINE = "593ec8a"

/**
 * file: URL → 文件系统路径。
 *
 * **不要**用 `new URL(...).pathname`：它返回的是**百分号编码**后的路径，
 * 仓被放在带空格（`/tmp/sp ace`）或非 ASCII（中文）目录里时会变成
 * `/tmp/sp%20ace/...`，readFileSync 直接 ENOENT，门禁当场崩掉。
 * `fileURLToPath` 才做正确的反转义。
 */
export function fileUrlPath(url: URL): string {
  return fileURLToPath(url)
}

export type Category =
  | "upstream-identical"
  | "host"
  | "fork-held"
  | "opentui-adaptation"
  | "prune-trim"

export type ManifestEntry = {
  category: Category
  note: string
}

export type Manifest = Record<string, ManifestEntry>

const VALID_CATEGORIES: ReadonlySet<Category> = new Set([
  "upstream-identical",
  "host",
  "fork-held",
  "opentui-adaptation",
  "prune-trim",
])

const MANIFEST_PATH = fileUrlPath(new URL("./classification-manifest.json", import.meta.url))

/** 读取并校验分类清单。 */
export function loadManifest(path: string = MANIFEST_PATH): Manifest {
  const text = readFileSync(path, "utf8")
  const data = JSON.parse(text) as Record<string, ManifestEntry>
  for (const [file, entry] of Object.entries(data)) {
    if (!entry || typeof entry !== "object") {
      throw new Error(`manifest entry for ${file} is not an object`)
    }
    if (!VALID_CATEGORIES.has(entry.category)) {
      throw new Error(`manifest entry for ${file} has invalid category: ${String(entry.category)}`)
    }
    if (typeof entry.note !== "string" || entry.note.length === 0) {
      throw new Error(`manifest entry for ${file} is missing a note`)
    }
  }
  return data
}

/**
 * 单个文件的分类。
 * - manifest 有 entry → 返回该 entry 的 category（不论是否有 diff）。
 * - manifest 无 entry 且该 path 相对基线无 diff → "upstream-identical"。
 * - manifest 无 entry 且有 diff → 抛错（调用方计入扫描错误）。
 */
export function classify(path: string, manifest: Manifest): Category {
  const entry = manifest[path]
  if (entry) return entry.category
  if (!hasDiff(path)) {
    return "upstream-identical"
  }
  throw new Error(`uncategorized changed file: ${path} (add it to classification-manifest.json)`)
}

/** 该 path 相对基线是否有差异（git diff --name-only 命中即有）。 */
function hasDiff(path: string): boolean {
  const result = spawnSync("git", ["diff", "--name-only", `${BASELINE}..HEAD`, "--", path], {
    cwd: repoRoot(),
    encoding: "utf8",
  })
  if (result.status !== 0) {
    throw new Error(`git diff failed for ${path}: ${result.stderr}`)
  }
  return result.stdout.trim().length > 0
}

/**
 * 类别一致性：manifest 声称的 category 必须与 git 实际 diff 相符。
 *
 * 为什么需要它：`scanAll` 的旧逻辑只问「这个路径有 manifest entry 吗」，从不问
 * 「entry 声称的类别与 diff 一致吗」。清单是**人工维护**的，一条撒谎的 entry
 * 因此能全程绿灯——把 packages/tui/src/util/renderer.ts（真 0.9.19 适配）改写成
 * `{"category":"upstream-identical"}` 并提交，门禁一切正常，而升级手册的五段正是
 * 从这个字段派生的：下一次升级会照着「与上游一致」把它整文件覆盖，safeTerminalTitle
 * 的 InvalidPhase 修复随之消失，session 每次关闭都抛错。
 *
 * 规则双向：
 *   - upstream-identical            → 该路径必须**无** diff（或根本不在 diff 里）
 *   - host/fork-held/opentui-adaptation/prune-trim → 该路径必须**有** diff
 * 违反者与 uncategorized 分开报（`inconsistent`），让撒谎的 entry 自己报名字。
 */
export type Inconsistency = { path: string; category: Category; reason: string }

/**
 * 一致性判定。`inDiff` 由调用方从一次性的 `git diff --name-status` 结果传入，
 * 避免每个 entry 再 fork 一次 git。
 *
 * 返回 null 表示一致；否则返回 { reason }。
 *
 * 注意边界：一条 upstream-identical entry 指向一个**完全不在 diff 里**的路径是
 * 合法的（文件已恢复基线态 / 从未改过），不得报违规。
 */
function checkConsistency(
  path: string,
  category: Category,
  inDiff: boolean,
): { reason: string } | null {
  if (category === "upstream-identical") {
    if (inDiff) {
      return {
        reason:
          `manifest claims category "upstream-identical" but the file HAS a diff vs ${BASELINE}. ` +
          `Either the diff is real (re-file it under its true category) or the file was ` +
          `supposed to be restored to upstream (restore it).`,
      }
    }
    return null
  }
  if (!inDiff) {
    return {
      reason:
        `manifest claims category "${category}" but the file has NO diff vs ${BASELINE}. ` +
        `A diff-carrying category must describe a real change; re-file it as ` +
        `"upstream-identical" (and drop the entry) if the fork no longer touches it.`,
    }
  }
  return null
}

function repoRoot(): string {
  // scripts/ 的上一级即 agent-tui 仓根
  return fileUrlPath(new URL("..", import.meta.url))
}

/** 测试用：从任意 file: URL 出发求仓根（与本脚本运行时用的是同一套转换）。 */
export function repoRootOf(metaUrl: string | URL): string {
  const base = typeof metaUrl === "string" ? new URL(metaUrl) : metaUrl
  return fileUrlPath(new URL("..", base))
}

/** 测试用：分类清单路径。 */
export function manifestPathOf(metaUrl: string | URL): string {
  const base = typeof metaUrl === "string" ? new URL(metaUrl) : metaUrl
  return fileUrlPath(new URL("./classification-manifest.json", base))
}

/** 测试用：packages/tui/package.json 路径。 */
export function packageJsonPathOf(metaUrl: string | URL): string {
  const base = typeof metaUrl === "string" ? new URL(metaUrl) : metaUrl
  return fileUrlPath(new URL("../packages/tui/package.json", base))
}

/** `git diff --name-status BASELINE..HEAD` 的每行：{ status, path }。 */
type ChangedFile = { status: string; path: string }

/**
 * 解析 `git diff --name-status` 的一行。
 *
 * 状态与路径以制表符分隔，但**字段数随状态而变**：
 *   `M\tpath`            → 一个路径
 *   `R100\told\tnew`     → 重命名，两个路径
 *   `C100\tsrc\tcopy`    → 复制，两个路径
 *
 * R/C 取**新**路径（文件现在住在哪儿，也是清单该登记的键）；按第一个制表符
 * 一刀切会得到 `old\tnew` 这个拼接串，匹配不上任何清单条目，于是被报成幻影
 * 未分类。只按制表符切分，不按空白——路径本身可以含空格。
 */
export function parseNameStatusLine(line: string): { status: string; path: string } {
  const fields = line.split("\t")
  const status = fields[0] ?? ""
  // R/C 有两条路径，取最后一条（新路径）；其余取第二条。
  const path = status.startsWith("R") || status.startsWith("C")
    ? (fields[fields.length - 1] ?? "")
    : (fields[1] ?? "")
  return { status, path }
}

/** 一次性取出全部变更文件及其状态（A/M/D/R...）。 */
function changedFiles(): ChangedFile[] {
  const result = spawnSync("git", ["diff", "--name-status", `${BASELINE}..HEAD`], {
    cwd: repoRoot(),
    encoding: "utf8",
  })
  if (result.status !== 0) {
    throw new Error(`git diff --name-status failed: ${result.stderr}`)
  }
  return result.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map(parseNameStatusLine)
}

/** 全量扫描：对 `git diff --name-status BASELINE..HEAD` 的每个文件分类。 */
export function scanAll(manifest: Manifest = loadManifest()): {
  counts: Record<Category, number>
  uncategorized: string[]
  inconsistent: Inconsistency[]
  total: number
} {
  const files = changedFiles()
  // 一次性取出「有 diff 的非删除路径」集合，供一致性判定复用（不再逐 entry fork git）。
  const diffedPaths = new Set(files.filter((f) => f.status !== "D").map((f) => f.path))
  const counts: Record<Category, number> = {
    "upstream-identical": 0,
    host: 0,
    "fork-held": 0,
    "opentui-adaptation": 0,
    "prune-trim": 0,
  }
  const uncategorized: string[] = []
  const inconsistent: Inconsistency[] = []
  for (const { status, path } of files) {
    // 结构性规则：删除自动归 prune-trim，无需 manifest entry。
    if (status === "D") {
      counts["prune-trim"] += 1
      continue
    }
    // 非删除文件：manifest 有 entry 即分类；无 entry 即未分类。
    // （本循环只遍历有差异的文件，故 counts 里的 upstream-identical 恒为 0——
    //  无 diff 的文件不进循环。entry 声称 upstream-identical 的情形由下面的
    //  一致性检查单独覆盖，它要处理「entry 在清单里但路径不在 diff 里」。）
    const entry = manifest[path]
    if (entry) {
      counts[entry.category] += 1
    } else {
      uncategorized.push(path)
    }
  }
  // 一致性检查遍历**整份清单**（不只是 diff 里的路径）：撒谎的 upstream-identical
  // entry 可能指向一个根本没有 diff 的路径，那种情况只有全量遍历才看得见。
  for (const [path, entry] of Object.entries(manifest)) {
    const bad = checkConsistency(path, entry.category, diffedPaths.has(path))
    if (bad) inconsistent.push({ path, category: entry.category, reason: bad.reason })
  }
  return { counts, uncategorized, inconsistent, total: files.length }
}

/** CLI 入口：全量分类 + 打印统计；任何未分类文件或类别撒谎 exit 1。返回 exit code。 */
export function runFullScan(): number {
  const manifest = loadManifest()
  const { counts, uncategorized, inconsistent, total } = scanAll(manifest)
  console.log(`fork-vs-upstream classification (baseline ${BASELINE}):`)
  for (const [category, count] of Object.entries(counts)) {
    console.log(`  ${category}: ${count}`)
  }
  console.log(`  total changed files: ${total}`)
  if (uncategorized.length > 0) {
    console.error(`\nUNCATEGORIZED changed files (${uncategorized.length}):`)
    for (const file of uncategorized) {
      console.error(`  ${file}`)
    }
    console.error("\nAdd each file to scripts/classification-manifest.json with a category + note.")
  }
  if (inconsistent.length > 0) {
    console.error(`\nMANIFEST ENTRY INCONSISTENT WITH THE DIFF (${inconsistent.length}):`)
    for (const { path, reason } of inconsistent) {
      console.error(`  ${path}`)
      console.error(`    ${reason}`)
    }
    console.error(
      "\nEach manifest category must match the actual diff: \"upstream-identical\" means " +
        "no diff; every other category means a real one.",
    )
  }
  if (uncategorized.length > 0 || inconsistent.length > 0) return 1
  console.log("\nall changed files categorized ✓")
  return 0
}

/**
 * 导出面回归保护：基线 packages/tui/package.json 的全部 exports 键必须仍在
 * 当前 package.json 的 exports 里（spec 验收「上游公共 API 形状不变；
 * ./logo 等公开导出保留」）。返回 true 表示全部保留。
 */
export function tuiExportsRegression(): boolean {
  const baselineResult = spawnSync(
    "git",
    ["show", `${BASELINE}:packages/tui/package.json`],
    { cwd: repoRoot(), encoding: "utf8" },
  )
  if (baselineResult.status !== 0) {
    throw new Error(`git show baseline package.json failed: ${baselineResult.stderr}`)
  }
  const baseline = JSON.parse(baselineResult.stdout) as { exports?: Record<string, unknown> }
  const baselineExports = baseline.exports ?? {}
  const currentText = readFileSync(packageJsonPathOf(import.meta.url), "utf8")
  const current = JSON.parse(currentText) as { exports?: Record<string, unknown> }
  const currentExports = current.exports ?? {}
  for (const key of Object.keys(baselineExports)) {
    if (!(key in currentExports)) {
      console.error(`tui export regression: baseline key ${key} missing from current exports`)
      return false
    }
  }
  return true
}

// CLI 模式：直接执行本文件时跑全量扫描
if (import.meta.main) {
  const code = runFullScan()
  process.exit(code)
}