import { expect, test } from "bun:test"
import {
  BRAND_LABEL,
  BRAND_NAME,
  BRAND_TERMINAL_PREFIX,
  BRAND_VERSION,
  deriveTerminalPrefix,
} from "../src/brand"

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
  // 派生规则：品牌名按驼峰切词，取每个词的首字母后拼接、截到两位。
  // ImindDebugger 切成 ["Imind", "Debugger"] → I + D = "ID"。
  // 写成显式断言而不是重算一遍公式，免得公式改了测试跟着改、失去约束力。
  expect(BRAND_TERMINAL_PREFIX.length).toBeGreaterThan(0)
  expect(BRAND_TERMINAL_PREFIX).toBe(BRAND_TERMINAL_PREFIX.toUpperCase())
})

// 派生公式必须是**导出的纯函数**，不能封在 IIFE 里只对外暴露一个常量。
//
// 为什么值得钉：BRAND_NAME 编译期就是常量，所以只导出 BRAND_TERMINAL_PREFIX 时，
// 「换个品牌名会得到什么前缀」这条规则在生产代码里根本没有可执行的形态——任何断言
// 都只能退回到重算一遍公式（正是上一个测试注释里点名要避免的写法），或者干脆不测。
// 导出 deriveTerminalPrefix 之后，单词品牌名退化成两个字母这类规则才有真正的钉子。
test("the derivation is an exported pure function, not an IIFE-only constant", () => {
  expect(typeof deriveTerminalPrefix).toBe("function")
  // 常量本身必须与纯函数同源：两者不一致说明又有第二处硬编码冒出来了。
  expect(BRAND_TERMINAL_PREFIX).toBe(deriveTerminalPrefix(BRAND_NAME))
})

// 派生规则的三条分支都要钉住：多词取每词首字母、只切出一个词时取该词首两个字母、
// 正则一无所获时取前两个字符。
//
// 为什么值得钉单词那一条：brand.ts 的文档注释承诺单词品牌名退化成首两个字母，但驼峰
// 切词的正则把 `Trace` 匹配成**一个**词，「取每个词首字母」这条路只产出 `T`。一个字母
// 的终端前缀是很差的品牌面（tmux/iTerm 标签页上 `T | 读一下 0x20000000`），而且
// 注释与实现不一致正是本轮修复的缺陷类。
test("deriveTerminalPrefix: multi-word brands take each word's initial", () => {
  expect(deriveTerminalPrefix("ImindDebugger")).toBe("ID")
  expect(deriveTerminalPrefix("SudoDebugger")).toBe("SD")
  expect(deriveTerminalPrefix("OpenCode")).toBe("OC")
})

test("deriveTerminalPrefix: single-word brands take their first two letters", () => {
  // 这是注释里承诺、修复前却做不到的那一条：不是 "T" / "V"。
  expect(deriveTerminalPrefix("Trace")).toBe("TR")
  expect(deriveTerminalPrefix("Vercel")).toBe("VE")
  expect(deriveTerminalPrefix("Imind")).toBe("IM")
  // 全小写 / 全大写的单词品牌名同样退化（正则把整串当一个词）
  expect(deriveTerminalPrefix("debugger")).toBe("DE")
  expect(deriveTerminalPrefix("OPCODE")).toBe("OP")
})

test("deriveTerminalPrefix: names the regex cannot split fall back to the first two characters", () => {
  // 正则一无所获（纯数字/纯标点）时的兜底分支——注意这与上面的单词品牌名是**不同**的分支
  expect(deriveTerminalPrefix("42")).toBe("42")
  expect(deriveTerminalPrefix("--")).toBe("--")
  expect(deriveTerminalPrefix("")).toBe("")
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