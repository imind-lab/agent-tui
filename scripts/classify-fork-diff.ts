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
//   upstream-identical  相对基线无差异
//   host                fork 品牌/宿主代码（含 fork 自有测试）
//   fork-held           用户拍板豁免、保留 fork 版的文件
//   opentui-adaptation  opentui 0.9.19 API 适配，必须留在上游文件内
//   prune-trim          裁剪连带（删除自动归此类；修改需 manifest entry）

import { readFileSync } from "node:fs"
import { spawnSync } from "node:child_process"

export const BASELINE = "593ec8a"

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

const MANIFEST_PATH = new URL("./classification-manifest.json", import.meta.url).pathname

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

function repoRoot(): string {
  // scripts/ 的上一级即 agent-tui 仓根
  return new URL("..", import.meta.url).pathname
}

/** `git diff --name-status BASELINE..HEAD` 的每行：{ status, path }。 */
type ChangedFile = { status: string; path: string }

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
    .map((line) => {
      const tab = line.indexOf("\t")
      return { status: line.slice(0, tab), path: line.slice(tab + 1) }
    })
}

/** 全量扫描：对 `git diff --name-status BASELINE..HEAD` 的每个文件分类。 */
export function scanAll(manifest: Manifest = loadManifest()): {
  counts: Record<Category, number>
  uncategorized: string[]
  total: number
} {
  const files = changedFiles()
  const counts: Record<Category, number> = {
    "upstream-identical": 0,
    host: 0,
    "fork-held": 0,
    "opentui-adaptation": 0,
    "prune-trim": 0,
  }
  const uncategorized: string[] = []
  for (const { status, path } of files) {
    // 结构性规则：删除自动归 prune-trim，无需 manifest entry。
    if (status === "D") {
      counts["prune-trim"] += 1
      continue
    }
    // 非删除文件：manifest 有 entry 即分类；无 entry 即未分类。
    // （扫描只遍历有差异的文件，故 upstream-identical 在此恒为 0。）
    const entry = manifest[path]
    if (entry) {
      counts[entry.category] += 1
    } else {
      uncategorized.push(path)
    }
  }
  return { counts, uncategorized, total: files.length }
}

/** CLI 入口：全量分类 + 打印统计；任何未分类文件 exit 1。返回 exit code。 */
export function runFullScan(): number {
  const manifest = loadManifest()
  const { counts, uncategorized, total } = scanAll(manifest)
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
    return 1
  }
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
  const currentText = readFileSync(
    new URL("../packages/tui/package.json", import.meta.url).pathname,
    "utf8",
  )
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