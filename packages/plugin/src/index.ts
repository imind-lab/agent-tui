// Fork trim (agent-tui): the upstream `index.ts` is the v1 server-side plugin
// API (PluginInput/AuthHook/WorkspaceAdapter/...) and imports the removed
// `@opencode-ai/sdk` v1 surface plus `./shell.js`/`./tool.js`. The retained
// host only needs the plugin-config types consumed by `src/tui.ts`, so the
// server-side API surface is dropped with the server-side cut.
export type PluginOptions = Record<string, unknown>

export type Config = {
  $schema?: string
  theme?: string
  plugin?: Array<string | [string, PluginOptions]>
  /** TUI-specific config section (opencode tui.json surface). */
  tui?: Record<string, unknown>
}
