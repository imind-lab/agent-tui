import { describe, expect, test } from "bun:test"
import path from "node:path"
import { SCRIPT_NAME, SCRIPT_NAME_PREFIX } from "./cli/script-name"
import { BRAND_NAME, BRAND_VERSION, UI } from "./cli/ui"

// 裁剪后宿主的最小门控测试（Task 3 Step 5）：
// (a) scriptName 常量与 show() gate 前缀必须同源（防双前缀/前缀被吞）；
// (b) --version 输出中性，不再含 trace32。

describe("scriptName single source", () => {
  test("show() gate prefix derives from the SCRIPT_NAME constant", () => {
    expect(SCRIPT_NAME_PREFIX).toBe(`${SCRIPT_NAME} `)
  })

  test("neutral name: neither scriptName nor prefix contains trace32", () => {
    expect(SCRIPT_NAME).not.toContain("trace32")
    expect(SCRIPT_NAME_PREFIX).not.toContain("trace32")
  })
})

describe("brand", () => {
  test("cli brand matches the ImindDebugger TUI brand", () => {
    expect(BRAND_NAME).toBe("ImindDebugger")
    expect(BRAND_VERSION).toBe("0.1.0")
    expect(UI.logo()).toContain("ImindDebugger")
    expect(UI.logo()).toContain("v0.1.0")
  })
})

describe("cli entry", () => {
  test("--version exits 0 and prints a neutral version without trace32", async () => {
    const packageRoot = path.resolve(import.meta.dir, "..")
    const proc = Bun.spawn(["bun", "src/index.ts", "--version"], {
      cwd: packageRoot,
      stdout: "pipe",
      stderr: "pipe",
    })
    const [stdout, stderr] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ])
    const exitCode = await proc.exited

    expect(exitCode).toBe(0)
    const output = `${stdout}\n${stderr}`
    // InstallationVersion 未注入时为 "local"；构建注入时是品牌版本号。
    expect(output).toMatch(/local|ImindDebugger/)
    expect(output).not.toContain("trace32")
  })
})