// scriptName 中性常量的唯一事实来源：yargs 装配（.scriptName(SCRIPT_NAME)）与
// show() gate 的前缀判断（startsWith(SCRIPT_NAME_PREFIX)）都必须从这里取，
// 保证命令名与 help/logo 前缀永远同源（防双前缀/前缀被吞）。
export const SCRIPT_NAME = "agent-tui"
// yargs 生成的 help 输出已带 `${SCRIPT_NAME} ` 前缀时不再重复打印 logo。
export const SCRIPT_NAME_PREFIX = `${SCRIPT_NAME} `