import { cmd } from "./cmd"
import { UI } from "@/cli/ui"

export const AttachCommand = cmd({
  command: "attach <url>",
  describe: "attach to a direct NDJSON backend (url is a placeholder, http://t32.direct convention)",
  builder: (yargs) =>
    yargs
      .positional("url", {
        type: "string",
        describe: "http://t32.direct (virtual address, intercepted by the in-process fetch)",
        demandOption: true,
      })
      .option("dir", {
        type: "string",
        description: "directory to run in",
      })
      .option("continue", {
        alias: ["c"],
        describe: "continue the last session",
        type: "boolean",
      })
      .option("session", {
        alias: ["s"],
        type: "string",
        describe: "session id to continue",
      })
      .option("fork", {
        type: "boolean",
        describe: "fork the session when continuing (use with --continue or --session)",
      }),
  handler: async (args) => {
    const directory = (() => {
      if (!args.dir) return undefined
      try {
        process.chdir(args.dir)
        return process.cwd()
      } catch {
        // If the directory doesn't exist locally (remote attach), pass it through.
        return args.dir
      }
    })()

    // 直连模式：launcher（agent-tui）设 T32_DIRECT_BACKEND=1 走 cli/tui/direct.ts，
    // spawn 直连后端，把 stdout NDJSON 事件接成 `events`、内存 fetch（REST 语义走
    // 同一对管道）都注入 TUI。`attach <url>` 的 positional url 只是占位，真实端点
    // 以内存 fetch 为准（HTTP attach / mini 分支已随服务端裁剪移除）。
    if (process.env.T32_DIRECT_BACKEND === "1") {
      const { createDirectTransport } = await import("../tui/direct")
      const transport = await createDirectTransport()
      // Everything after the spawn sits inside the try/finally so a rejection
      // (a corrupt tui.json failing TuiConfig.get(), a failing dynamic import)
      // still reaps the backend. Outside it, the child was reparented rather
      // than killed and kept holding MCP/TRACE32 resources.
      try {
        const { TuiConfig } = await import("@/config/tui")
        const { Effect } = await import("effect")
        const { run } = await import("../tui/layer")
        const { createLegacyTuiPluginHost } = await import("../tui/plugin-host")
        const config = await TuiConfig.get()
        await Effect.runPromise(
          run({
            url: transport.url,
            fetch: transport.fetch,
            config,
            pluginHost: createLegacyTuiPluginHost(),
            args: {
              continue: args.continue,
              sessionID: args.session,
              fork: args.fork,
            },
            directory,
            events: transport.events,
          }),
        )
      } finally {
        await transport.cleanup()
      }
      return
    }

    // Without T32_DIRECT_BACKEND=1 this host has no HTTP/SSE branch to take —
    // fail loudly instead of silently exiting.
    UI.error(
      "attach only supports direct mode (the launcher injects T32_DIRECT_BACKEND=1); HTTP attach was removed with the server-side cut",
    )
    process.exitCode = 1
  },
})