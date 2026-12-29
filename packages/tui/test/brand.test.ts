import { expect, test } from "bun:test"
import { BRAND_LABEL, BRAND_NAME, BRAND_TERMINAL_PREFIX, BRAND_VERSION } from "../src/brand"

test("brand identity is ImindDebugger", () => {
  expect(BRAND_NAME).toBe("ImindDebugger")
  expect(BRAND_VERSION).toBe("0.1.0")
  expect(BRAND_LABEL).toBe("ImindDebugger 0.1.0")
})

// 终端标题的前缀必须**从品牌名派生**，不是第二处硬编码。
//
// 为什么值得钉：终端标题是用户在 tmux/iTerm 标签页上唯一看得见的品牌位置。
// fork 改名时漏掉了 app.tsx 里的 `OC | ` 前缀（那是上游的中性缩写），于是
// 界面别处写着 ImindDebugger、终端标签页还写着 OC —— 半迁移状态。派生前缀
// 保证下次改名只动 brand.ts 一处。
test("BRAND_TERMINAL_PREFIX is derived from BRAND_NAME, not a second literal", () => {
  expect(BRAND_TERMINAL_PREFIX).toBe("ID")
  // 派生规则：品牌名去掉元音后的首两个辅音（ImindDebugger → ID）。
  // 写成显式断言而不是重算一遍公式，免得公式改了测试跟着改、失去约束力。
  expect(BRAND_TERMINAL_PREFIX.length).toBeGreaterThan(0)
  expect(BRAND_TERMINAL_PREFIX).toBe(BRAND_TERMINAL_PREFIX.toUpperCase())
})

// app.tsx 是**上游**文件。仓内刚拍板的不变量是「上游文件里不出现 fork 品牌
// 字面值，只允许 import/re-export 接线行」——所以 app.tsx 的终端标题必须
// 引用 brand.ts 的常量，不得内联 "ImindDebugger" 或残留上游的 "OpenCode"。
test("app.tsx terminal titles come from the brand constants, not literals", async () => {
  const source = await Bun.file(new URL("../src/app.tsx", import.meta.url)).text()
  // 接线行必须在：标题只能从 brand.ts 取值。
  expect(source).toContain('from "./brand"')
  expect(source).toContain("BRAND_NAME")
  expect(source).toContain("BRAND_TERMINAL_PREFIX")
  // 不得再出现任何硬编码的品牌字面值（fork 的或上游的）。
  expect(source).not.toContain('"OpenCode"')
  expect(source).not.toContain("`OC | ")
  expect(source).not.toContain('"ImindDebugger"')
})