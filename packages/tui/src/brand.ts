/**
 * 品牌文案（ImindDebugger）。
 *
 * TUI 里所有可见的产品名 / 版本号都从这里取。
 * fork 自 opencode v1.19.5，品牌可随仓改。
 */
export const BRAND_NAME = "ImindDebugger"
export const BRAND_VERSION = "0.1.0"
export const BRAND_LABEL = `${BRAND_NAME} ${BRAND_VERSION}`

/**
 * 从品牌名派生终端标题前缀（导出成纯函数，好让规则本身可测）。
 *
 * 规则：品牌名按驼峰切词，取每个词的首字母拼接后截到两位（ImindDebugger 切成
 * ["Imind", "Debugger"] → I + D = "ID"）。**只切出一个词**时（品牌名不含驼峰，
 * 或整个大写/整个小写）取该词的首两个字母（Trace → "TR"、OPCODE → "OP"）——
 * 单字母前缀是很差的品牌面。正则一个词都切不出来时（纯数字/纯标点）兜底取前两个
 * 字符并大写。
 */
export function deriveTerminalPrefix(brandName: string): string {
  const words = brandName.match(/[A-Z]?[a-z]+|[A-Z]+(?![a-z])/g)
  if (!words || words.length === 0) return brandName.slice(0, 2).toUpperCase()
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase()
  return words
    .map((word) => word[0]!.toUpperCase())
    .join("")
    .slice(0, 2)
}

/**
 * 终端标题前缀（`ID | <会话标题>`）。
 *
 * 从 `BRAND_NAME` **派生**，不是第二处硬编码：终端标签页是用户在 tmux/iTerm
 * 上唯一看得见的品牌位置，硬编码的前缀会在下次改名时再次变成半迁移状态
 * （界面写着新品牌、标签页还写着旧缩写 —— fork 改名时就漏掉了 app.tsx 里
 * 上游的 `OC | `）。派生规则见 `deriveTerminalPrefix`。
 */
export const BRAND_TERMINAL_PREFIX = deriveTerminalPrefix(BRAND_NAME)
