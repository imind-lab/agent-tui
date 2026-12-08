import type { TuiPluginHost } from "@opencode-ai/tui/plugin/runtime"

// 直连宿主的 no-op 插件宿主：原 `createLegacyTuiPluginHost()`（@/plugin/tui/runtime，
// 随 src/plugin/ 裁剪移除）替换为空宿主，签名不变。
// TUI 内置 feature-plugins（侧栏分区 sidebar：files/mcp/lsp/todo/footer 等）不依赖
// 宿主，空宿主不影响渲染；外部 TUI 插件在此宿主下不加载。
export function createLegacyTuiPluginHost(): TuiPluginHost {
  return {
    start: async () => {},
    dispose: async () => {},
  }
}