// 分类：host（fork 自有品牌代码）。
/**
 * opencode CLI 侧的品牌文案（ImindDebugger）。
 *
 * 与 `packages/tui/src/brand.ts` 同源约定：TUI 与 CLI 必须显示同一个品牌，
 * `packages/opencode/src/index.test.ts` 钉住二者一致。
 *
 * 为什么单独成文件而不是写在 `cli/ui.ts` 里：`cli/ui.ts` 是上游文件，fork 的品牌
 * 字面值不能渗进上游文件内部——上游升级会整段覆盖它。基线那一行是
 * `export const BRAND_NAME = "SudoDebugger"`，fork 曾就地改值，正是这个违规。
 *
 * 与上游文件之间留的是**两行**接线（不是一行，也不是零行），都在 `cli/ui.ts` 顶部：
 *   import { BRAND_NAME, BRAND_VERSION } from "./host/brand"
 *   export { BRAND_NAME, BRAND_VERSION }
 * 为什么不能少掉 re-export 那一行：`cli/ui.ts` 的 `logo()` 在**文件内部**就用这两个
 * 常量拼 wordmark，删掉声明它就引用不到；而 `export` 那行是为了不让
 * `from "./cli/ui"` 的既有导入面破掉。
 *
 * 为什么 `cli/ui.ts` 做不到与基线零 diff（本文件存在但上游文件仍带 diff 的原因）：
 * 零 diff 就等于把 `BRAND_NAME = "SudoDebugger"` 放回去，而 `logo()` 读的正是这个
 * 就地常量，于是 CLI 会重新打印 `SudoDebugger`——那是真实的生产回归，不是测试问题。
 * 故 `cli/ui.ts` 恒有 diff，归 `opentui-adaptation` 类（它是「上游文件里的 fork 接线行」）。
 * `scripts/classify-fork-diff.test.ts` 钉住它**不含任何品牌字面值**且两行接线在位。
 */
export const BRAND_NAME = "ImindDebugger"
export const BRAND_VERSION = "0.1.0"
