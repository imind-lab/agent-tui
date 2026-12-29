// 分类：host（fork 自有品牌代码）。
/**
 * opencode CLI 侧的品牌文案（ImindDebugger）。
 *
 * 与 `packages/tui/src/brand.ts` 同源约定：TUI 与 CLI 必须显示同一个品牌，
 * `packages/opencode/src/index.test.ts` 钉住二者一致。
 *
 * 为什么单独成文件而不是写在 `cli/ui.ts` 里：`cli/ui.ts` 是上游文件，
 * fork 的品牌逻辑不能渗进上游文件内部——上游升级会整段覆盖它。
 * 本文件与 `cli/ui.ts` 之间只留一条 import 接线行（见「升级手册」第 2 段），
 * `scripts/classify-fork-diff.test.ts` 钉住 `cli/ui.ts` 恒为 upstream-identical。
 */
export const BRAND_NAME = "ImindDebugger"
export const BRAND_VERSION = "0.1.0"