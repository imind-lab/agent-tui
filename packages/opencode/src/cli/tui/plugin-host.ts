import type { TuiPluginHost } from "@opencode-ai/tui/plugin/runtime"

// 直连宿主的精简插件宿主：原 `createLegacyTuiPluginHost()`（@/plugin/tui/runtime，
// 随 src/plugin/ 裁剪移除）替换为最小实现，签名不变。
//
// 外部 TUI 插件与插件管理在原实现里被整段裁剪，这里不重新引入；
// 但宿主必须保留原 `init()` 的第一行 —— `input.runtime.setupSlots(api)`：
// TUI 的 `<pluginRuntime.Slot>` 是信号驱动（slots.tsx: `view()(props)`），
// 只有 setupSlots 里 setView 之后才会渲染默认内容（首页 Logo / Prompt / footer
// 都在 Slot 的 default children 里）。宿主不跑 setupSlots 时 Slot 恒返回 null，
// 首页只剩空壳 —— 这不是"空宿主不影响渲染"。
export function createLegacyTuiPluginHost(): TuiPluginHost {
  return {
    start: async (input) => {
      // 原 plugin/tui/runtime.ts 的 init() 在加载任何插件之前先装配槽位注册表。
      try {
        input.runtime.setupSlots(input.api)
      } catch (error) {
        console.error("Failed to set up TUI plugin slots", error)
      }
    },
    dispose: async () => {},
  }
}
