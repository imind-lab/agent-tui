// 可达性分析（Task 3）：从可达根出发沿 import 图遍历，找出「源码图里无人 import」
// 的候选文件，供人工裁决删除。
//
// 契约来源：.superpowers/sdd/2026-12-29-agent-tui-host-isolation/task-3-brief.md
//
// 为什么不能用朴素 grep：包入口（app.tsx / index.tsx / runtime.tsx / keymap.tsx）
// 由 package.json exports 消费，源码里没有任何 import 指向它们，grep 必然误判。
// 真死代码只能从可达根（exports + CLI bin 入口）出发遍历才判得准。
//
// 可达根（loadEntryPoints）：
//   1. packages/tui/package.json 的全部 exports 目标
//   2. packages/plugin/package.json 的全部 exports 目标
//   3. packages/sdk/js/package.json 的全部 exports 目标
//   4. packages/opencode 的 bin 指向的 src/index.ts（CLI 入口；该包 exports 是
//      通配 {"./*": "./src/*.ts"}，无法枚举到具体文件，只能靠 bin 认根）
//   5. 各包内的测试文件（*.test.ts(x) / test/**）——由 bun test 直接执行，是活入口
//
// 条数一律从 package.json / tsconfig 动态读出，不在代码里硬编码（硬编码会随上游漂）。
//
// 遍历范围：packages 下各包 src 目录里的 .ts/.tsx，不在可达集即为候选。
// .d.ts 与资源文件（json/png/mp3）不参与候选判定，但被 import 到时算可达。
//
// 解析覆盖的 specifier 形态：
//   - 相对路径 "./x" / "../x"（带或不带扩展名、目录 index、`.js`→`.ts` 源码映射）
//   - 跨包裸 specifier "@opencode-ai/<pkg>/<sub>"（按目标包 exports 优先，再回退 src/）
//   - opencode 的 tsconfig paths 别名 "@/<sub>" → packages/opencode/src/<sub>
//   - 静态 import/export ... from、副作用 import "x"、动态 import("x")、require("x")
//
// 运行（agent-tui 根目录）：
//   bun scripts/reachability.ts          # 打印不可达候选清单
//   bun test ./scripts/reachability.test.ts

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"

/** 一个包目录名 → workspace 内 @opencode-ai/ 子路径前缀的映射。 */
const PKG_BY_SCOPE: Record<string, string> = {
  tui: "packages/tui",
  core: "packages/core",
  plugin: "packages/plugin",
  ui: "packages/ui",
  sdk: "packages/sdk/js",
}

/** 参与可达性遍历的源码扩展名（.d.ts 由 SRC_EXT 排除，单独判定）。 */
const SRC_EXT = [".ts", ".tsx"] as const
/** 相对 specifier 的候选后缀（顺序即优先级）。 */
const RESOLVE_SUFFIX = ["", ".ts", ".tsx", ".d.ts", ".js", ".jsx", ".mjs", ".cjs", ".json"]
/** 目录 specifier 的 index 候选后缀。 */
const INDEX_SUFFIX = [".ts", ".tsx", ".d.ts", ".js", ".jsx", ".mjs", ".cjs", ".json"]

/** 跳过的目录名（依赖、构建产物、版本库元数据）。 */
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "out", "target"])

/** 把绝对路径转成仓库相对的 posix 形式（候选清单的可读输出格式）。 */
function toRepoPath(root: string, abs: string): string {
  return relative(root, abs).split(sep).join("/")
}

/** 递归收集目录下的 .ts/.tsx 文件（跳过 node_modules / dist / .git 等）。 */
export function collectSourceFiles(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue
    const full = join(dir, entry)
    let st
    try {
      st = statSync(full)
    } catch {
      continue
    }
    if (st.isDirectory()) {
      collectSourceFiles(full, out)
    } else if (SRC_EXT.some((ext) => entry.endsWith(ext))) {
      out.push(full)
    }
  }
  return out
}

/** 读 package.json；缺失或损坏返回 null（缺包的 exports 时回退 src/ 布局）。 */
function readPackageJson(pkgDir: string): Record<string, unknown> | null {
  try {
    return JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8")) as Record<string, unknown>
  } catch {
    return null
  }
}

/** package.json 的 exports 值 → 绝对路径（只接受字符串目标；通配/条件导出跳过）。 */
function exportTargets(pkgDir: string): string[] {
  const pkg = readPackageJson(pkgDir)
  const exports = pkg?.exports
  if (!exports || typeof exports !== "object" || Array.isArray(exports)) return []
  const targets: string[] = []
  for (const value of Object.values(exports as Record<string, unknown>)) {
    if (typeof value !== "string") continue
    if (value.includes("*")) continue // 通配导出无法枚举到具体文件
    targets.push(resolve(pkgDir, value))
  }
  return targets
}

/**
 * 全部可达根：各包 exports 目标 + opencode CLI 的 bin 入口。
 * 从 package.json 动态读取——exports 条数随上游变化，硬编码会漂。
 */
export function loadEntryPoints(root: string): string[] {
  const packagesDir = join(root, "packages")
  const entries: string[] = []

  for (const pkgDir of [join(packagesDir, "tui"), join(packagesDir, "plugin"), join(packagesDir, "sdk/js")]) {
    entries.push(...exportTargets(pkgDir))
  }

  // opencode 的 exports 是 {"./*": "./src/*.ts"} 通配（无法枚举到具体文件），
  // 所以它的可达根是 bin 指向的 CLI 入口。bin 既可能是字符串也可能是
  // { "<name>": "<path>" } 映射表——两种都要认，漏掉就整包误判为死代码。
  const opencodeDir = join(packagesDir, "opencode")
  const opencode = readPackageJson(opencodeDir)
  const bin = opencode?.bin
  const binPaths: string[] = []
  if (typeof bin === "string") {
    binPaths.push(bin)
  } else if (bin && typeof bin === "object" && !Array.isArray(bin)) {
    for (const value of Object.values(bin as Record<string, unknown>)) {
      if (typeof value === "string") binPaths.push(value)
    }
  }
  for (const binPath of binPaths) {
    const resolvedBin = resolve(opencodeDir, binPath)
    // bin/opencode 是 shell 包装脚本，它拉起的真正 TS 入口是 src/index.ts
    if (existsSync(resolvedBin)) entries.push(resolvedBin)
    entries.push(join(opencodeDir, "src/index.ts"))
  }

  return [...new Set(entries)].filter((entry) => existsSync(entry)).sort()
}

/** 该包 tsconfig 里 "@/*" 的前缀替换规则（无 tsconfig 或无 paths 返回 null）。 */
function pathAliasFor(pkgDir: string): { prefix: string; target: string } | null {
  try {
    const tsconfig = JSON.parse(readFileSync(join(pkgDir, "tsconfig.json"), "utf8")) as {
      compilerOptions?: { paths?: Record<string, string[]> }
    }
    const paths = tsconfig.compilerOptions?.paths
    if (!paths) return null
    for (const [pattern, mappings] of Object.entries(paths)) {
      if (!pattern.endsWith("/*") || !Array.isArray(mappings) || mappings.length === 0) continue
      const prefix = pattern.slice(0, -1) // "@/*" -> "@/"
      const target = mappings[0].replace(/\/\*$/, "") // "./src/*" -> "./src"
      return { prefix, target }
    }
    return null
  } catch {
    return null
  }
}

/** 尝试把绝对 base 解析成真实文件（补扩展名，或当目录时找 index）。 */
function tryFile(base: string): string | null {
  for (const suffix of RESOLVE_SUFFIX) {
    const candidate = base + suffix
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate
  }
  // TS 的 ESM 源码映射：`./client.js` 在无 client.js 时指向同目录的 client.ts
  // （packages/sdk/js 全用这种写法；漏掉它会让整个 sdk 包被误判成死代码）。
  const jsSubstituted = base.replace(/\.(js|jsx|mjs|cjs)$/, "")
  if (jsSubstituted !== base) {
    for (const suffix of [".ts", ".tsx", ".d.ts"]) {
      const candidate = jsSubstituted + suffix
      if (existsSync(candidate) && statSync(candidate).isFile()) return candidate
    }
  }
  for (const suffix of INDEX_SUFFIX) {
    const candidate = join(base, `index${suffix}`)
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate
  }
  return null
}

/**
 * 把一个 import specifier 从 fromFile 的位置解析成绝对路径。
 * 解析不到（第三方包、node: 内置、坏路径）返回 null。
 */
export function resolveSpecifier(fromFile: string, specifier: string): string | null {
  const origin = resolve(fromFile) // 归一化：消掉 URL.pathname 带来的尾斜杠

  // 相对路径
  if (specifier.startsWith(".")) {
    return tryFile(resolve(dirname(origin), specifier))
  }

  // opencode 的 "@/*" paths 别名：从文件位置逐层向上找配置了该 alias 的包
  let probe = dirname(origin)
  for (let depth = 0; depth < 4; depth++) {
    const alias = pathAliasFor(probe)
    if (alias && specifier.startsWith(alias.prefix)) {
      const sub = specifier.slice(alias.prefix.length)
      const resolved = tryFile(resolve(probe, alias.target, sub))
      if (resolved) return resolved
    }
    const parent = dirname(probe)
    if (parent === probe) break
    probe = parent
  }

  // 跨包裸 specifier "@opencode-ai/<pkg>/<sub>"
  const match = /^@opencode-ai\/([^/]+)\/?(.*)$/.exec(specifier)
  if (match) {
    const [, scopeName, sub] = match
    const pkgRel = PKG_BY_SCOPE[scopeName]
    if (!pkgRel) return null
    const root = workspaceRoot(origin)
    if (!root) return null
    const pkgDir = join(root, pkgRel)
    if (!existsSync(join(pkgDir, "package.json"))) return null

    // 目标包自己的 exports 优先（子路径与 "." 两种写法都试）
    const pkg = readPackageJson(pkgDir)
    const exports = pkg?.exports
    if (exports && typeof exports === "object" && !Array.isArray(exports)) {
      const table = exports as Record<string, unknown>
      const candidateKeys = sub ? [`./${sub}`, `.${sub}`] : ["."]
      for (const key of candidateKeys) {
        const value = table[key]
        if (typeof value === "string" && !value.includes("*")) {
          const target = tryFile(resolve(pkgDir, value))
          if (target) return target
        }
      }
    }
    // 回退：<pkg>/src/<sub>
    if (sub) return tryFile(join(pkgDir, "src", sub))
    return tryFile(join(pkgDir, "src", "index"))
  }

  return null
}

/** 缓存：fromFile 所在 workspace 根（含 packages/ 与 package.json 的最近祖先）。 */
const rootCache = new Map<string, string | null>()

function workspaceRoot(fromFile: string): string | null {
  const cached = rootCache.get(fromFile)
  if (cached !== undefined) return cached
  let found: string | null = null
  let probe = dirname(fromFile)
  for (let depth = 0; depth < 8; depth++) {
    if (existsSync(join(probe, "packages")) && existsSync(join(probe, "package.json"))) {
      found = probe
      break
    }
    const parent = dirname(probe)
    if (parent === probe) break
    probe = parent
  }
  rootCache.set(fromFile, found)
  return found
}

/** 该文件是否是 bun test 直接执行的测试入口（活的可达根，不是死代码候选）。 */
function isTestFile(base: string, abs: string): boolean {
  const rel = toRepoPath(base, abs)
  if (/\.(test|spec)\.(ts|tsx)$/.test(rel)) return true
  return rel.split("/").includes("test") || rel.split("/").includes("__tests__")
}

/** 收集包内全部测试文件（test 目录 + *.test.* + *.spec.*），作为额外可达根。 */
function collectTestFiles(packagesDir: string): string[] {
  const all = collectSourceFiles(packagesDir)
  const base = resolve(packagesDir, "../..")
  return all.filter((file) => isTestFile(base, file))
}

/**
 * 从源码里抽取全部 import specifier。
 *
 * 每条正则都以行首锚定或不做跨语句回溯，避免 `[\s\S]*?` 越过一条 import
 * 抓到下一条的 specifier（那样会漏掉中间的 specifier 或跨语句错配）。
 */
export function extractSpecifiers(source: string): string[] {
  const found = new Set<string>()

  // import ... from "x" / export ... from "x"：同一行内匹配，不跨行回溯
  const fromPattern = /\b(?:import|export)\b[^\n]*?\bfrom\s*"([^"\n]+)"/g
  for (const m of source.matchAll(fromPattern)) found.add(m[1])

  // 多行 import { a, b } from "x"：从关键字起到首个 "from" 之间不要求同行
  const multilinePattern = /\b(?:import|export)\s+(?:type\s+)?[^;"']*?\bfrom\s*"([^"\n]+)"/g
  for (const m of source.matchAll(multilinePattern)) found.add(m[1])

  // 副作用 import：import "x"
  for (const m of source.matchAll(/\bimport\s*"([^"\n]+)"/g)) found.add(m[1])

  // 动态 import("x")
  for (const m of source.matchAll(/\bimport\s*\(\s*"([^"\n]+)"\s*\)/g)) found.add(m[1])

  // require("x")
  for (const m of source.matchAll(/\brequire\s*\(\s*"([^"\n]+)"\s*\)/g)) found.add(m[1])

  return [...found]
}

/**
 * 不可达候选：packages 下各包 src 目录中不在可达集里的源文件。
 *
 * 除传入的 entries 外，包内测试文件（`*.test.ts` / `*.test.tsx` / `test/**`）
 * 也作为可达根——它们由 `bun test` 直接执行，是活的入口，其独占依赖不算死代码。
 *
 * 返回仓库相对 posix 路径、升序——稳定输出便于人工裁决与 diff 审阅。
 * 注意这是**候选**而非判决：Solid JSX 的编译期引用、未识别的动态构造
 * specifier 都可能让文件看起来不可达。删除前必须逐个核实，并以
 * `bun test` + 包级 `tsgo --noEmit` 全绿为门槛。
 */
export function findUnreachable(root: string, entries: string[]): string[] {
  const base = resolve(root) // 归一化根路径
  const packagesDir = join(base, "packages")
  const candidates = collectSourceFiles(packagesDir)

  const roots = new Set<string>(entries)
  for (const file of candidates) {
    if (isTestFile(base, file)) roots.add(file)
  }
  for (const file of collectTestFiles(packagesDir)) roots.add(file)

  const reachable = new Set<string>()
  const queue: string[] = []
  for (const entry of roots) {
    if (!reachable.has(entry)) {
      reachable.add(entry)
      queue.push(entry)
    }
  }

  while (queue.length > 0) {
    const file = queue.pop() as string
    let source: string
    try {
      source = readFileSync(file, "utf8")
    } catch {
      continue
    }
    for (const specifier of extractSpecifiers(source)) {
      // 解析不到就是第三方包 / node: 内置 / 未落盘的坏路径——都不影响遍历，
      // 因为真正的 workspace 内依赖都会被 resolveSpecifier 命中。
      const target = resolveSpecifier(file, specifier)
      if (target === null) continue
      if (!reachable.has(target)) {
        reachable.add(target)
        queue.push(target)
      }
    }
  }

  // 候选只看各包 src 目录下的 .ts/.tsx（测试与脚本是工具入口，不是死代码候选；
  // .d.ts 是纯类型声明，ambient 声明没有 import 也合法，一律保留）。
  return candidates
    .filter((file) => file.includes(`${sep}src${sep}`))
    .filter((file) => !file.endsWith(".d.ts"))
    .filter((file) => !isTestFile(base, file))
    .filter((file) => !reachable.has(file))
    .map((file) => toRepoPath(base, file))
    .sort()
}

/** CLI 模式：打印可达根与不可达候选；有候选时 exit 0（候选需人工裁决，不是门禁）。 */
export function runReachability(root: string = resolve(new URL("..", import.meta.url).pathname)): number {
  const entries = loadEntryPoints(root)
  const packagesDir = join(root, "packages")
  const total = collectSourceFiles(packagesDir).length
  const unreachable = findUnreachable(root, entries)

  console.log("reachability analysis")
  console.log(`  entry points: ${entries.length}`)
  console.log(`  source files scanned (packages/**): ${total}`)
  console.log(`  unreachable candidates: ${unreachable.length}`)

  if (unreachable.length === 0) {
    console.log("\nno unreachable candidates ✓")
    return 0
  }

  console.log(`\nUNREACHABLE CANDIDATES (${unreachable.length}) — 逐个人工裁决，勿批量删除:`)
  for (const file of unreachable) console.log(`  ${file}`)
  console.log("\n删除门槛：每删一个文件跑 `bun test` + 包级 `tsgo --noEmit`，红则恢复。")
  console.log("包入口、动态 import、Solid JSX 编译期引用、.d.ts、资源文件一律保留。")
  return 0
}

// CLI 模式：直接执行本文件时跑可达性分析
if (import.meta.main) {
  process.exit(runReachability())
}