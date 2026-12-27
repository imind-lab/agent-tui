import { Prompt, type PromptRef } from "../component/prompt"
import { createEffect, createMemo, createSignal, onCleanup, onMount, Show } from "solid-js"
import { Logo } from "../component/logo"
import { useSync } from "../context/sync"
import { Toast } from "../ui/toast"
import { useArgs } from "../context/args"
import { useRouteData } from "../context/route"
import { usePromptRef } from "../context/prompt"
import { useLocal } from "../context/local"
import { usePluginRuntime } from "../plugin/runtime"
import { useEditorContext } from "../context/editor"
import { useTerminalDimensions } from "@opentui/solid"
import { useTuiConfig } from "../config"
import { HomeSessionDestinationProvider } from "./home/session-destination"
import { useUpdateNotification } from "../context/update-notification"
import { useTheme } from "../context/theme"
import { useExit } from "../context/exit"

let once = false
const placeholder = {
  normal: ["Where did the firmware crash?", "Dump 64 bytes at D:0x20000000", "Set a breakpoint at main and run"],
  shell: ["ls -la", "git status", "pwd"],
}

export function Home() {
  const pluginRuntime = usePluginRuntime()
  const sync = useSync()
  const route = useRouteData("home")
  const promptRef = usePromptRef()
  const [ref, setRef] = createSignal<PromptRef | undefined>()
  const args = useArgs()
  const local = useLocal()
  const editor = useEditorContext()
  const dimensions = useTerminalDimensions()
  const tuiConfig = useTuiConfig()
  const [logoWidth, setLogoWidth] = createSignal(0)
  const promptMaxWidth = createMemo(() => {
    const configured = tuiConfig.prompt?.max_width
    if (configured === "auto") return Math.max(75, Math.floor(dimensions().width * 0.7))
    return configured ?? 75
  })
  // The home logo spans 61.8% (golden ratio) of the prompt width (user request,
  // 2026-12-28).
  const logoTargetWidth = createMemo(() => Math.max(1, Math.floor(promptMaxWidth() * 0.618)))
  let sent = false

  onMount(() => {
    editor.clearSelection()
  })

  const bind = (r: PromptRef | undefined) => {
    setRef(r)
    promptRef.set(r)
    if (once || !r) return
    if (route.prompt) {
      r.set(route.prompt)
      once = true
      return
    }
    if (!args.prompt) return
    r.set({ input: args.prompt, parts: [] })
    once = true
  }

  // Wait for sync and model store to be ready before auto-submitting --prompt
  createEffect(() => {
    const r = ref()
    if (sent) return
    if (!r) return
    if (!sync.ready || !local.model.ready) return
    if (!args.prompt) return
    if (r.current.input !== args.prompt) return
    sent = true
    r.submit()
  })

  return (
    <HomeSessionDestinationProvider>
      <box flexGrow={1} alignItems="center" paddingLeft={2} paddingRight={2}>
        <box flexGrow={1} minHeight={0} />
        <box height={8} minHeight={0} flexShrink={1} />
        <box
          flexShrink={0}
          onSizeChange={function () {
            setLogoWidth(this.width)
          }}
        >
          <pluginRuntime.Slot name="home_logo" mode="replace">
            <Logo width={logoTargetWidth()} />
          </pluginRuntime.Slot>
        </box>
        <UpdateNotification width={logoWidth()} />
        {/* One blank row between the wordmark and the prompt (user request,
            2026-12-28: the zero-gap spacing read as too tight). */}
        <box height={1} flexShrink={0} />
        <box width="100%" maxWidth={promptMaxWidth()} zIndex={1000} flexShrink={0}>
          <pluginRuntime.Slot name="home_prompt" mode="replace" ref={bind}>
            <Prompt ref={bind} right={<pluginRuntime.Slot name="home_prompt_right" />} placeholders={placeholder} />
          </pluginRuntime.Slot>
        </box>
        <StartupStatus width={promptMaxWidth()} />
        <pluginRuntime.Slot name="home_bottom" />
        <box flexGrow={1} minHeight={0} />
        <Toast />
      </box>
      <box width="100%" flexShrink={0}>
        <pluginRuntime.Slot name="home_footer" mode="single_winner" />
      </box>
    </HomeSessionDestinationProvider>
  )
}

function UpdateNotification(props: { width: number }) {
  const update = useUpdateNotification()
  const exit = useExit()
  const { theme } = useTheme()
  const [hovered, setHovered] = createSignal(false)
  createEffect(() => {
    update.notification()
    setHovered(false)
  })

  return (
    <Show when={update.notification()} keyed>
      {(state) => (
        <box
          flexShrink={0}
          flexDirection="row"
          justifyContent="center"
          width={props.width}
          maxWidth="100%"
          gap={1}
          backgroundColor={hovered() ? theme.backgroundElement : undefined}
          onMouseOver={() => setHovered(true)}
          onMouseOut={() => setHovered(false)}
          onMouseUp={() => {
            if (state.type === "installed") return exit()
            update.open?.()
          }}
        >
          <text fg={theme.textMuted}>
            <span style={{ fg: theme.primary }}>{state.type === "installed" ? "/exit" : "/update"}</span>
            {state.type === "available"
              ? ` to install v${state.version}`
              : state.type === "major"
                ? " to upgrade to OpenCode 2.0"
                : state.target.type === "major"
                  ? " restart to use OpenCode 2.0"
                  : ` restart to use v${state.target.version}`}
          </text>
        </box>
      )}
    </Show>
  )
}

// TUI 启动自检结果：预检把 TRACE32 就绪情况写成 JSON 文件，
// 首页轮询读取 —— 未就绪时把报错显示在首页；ok 或文件还没出现时什么都不显示。
const STARTUP_STATUS_ENV = "TUI_STATUS"
const STARTUP_STATUS_FILE = ".agent-tui/tui_status.json"

function StartupStatus(props: { width: number }) {
  const { theme } = useTheme()
  const [error, setError] = createSignal<string | undefined>()

  onMount(() => {
    const custom = process.env[STARTUP_STATUS_ENV]
    const home = process.env.USERPROFILE ?? process.env.HOME
    const file = custom && custom.trim() ? custom.trim() : home ? home + "/" + STARTUP_STATUS_FILE : undefined
    if (!file) return
    const read = async () => {
      try {
        const text = await Bun.file(file).text()
        const data = JSON.parse(text)
        const message = data && data.ok === false ? data.error : undefined
        setError(typeof message === "string" && message.length > 0 ? message : undefined)
      } catch {
        // 文件还没写出来 / 正在被原子替换 —— 当作「暂无状态」
      }
    }
    read()
    const timer = setInterval(read, 1200)
    onCleanup(() => clearInterval(timer))
  })

  return (
    <Show when={error()} keyed>
      {(message) => (
        <box
          flexShrink={0}
          width={props.width}
          maxWidth="100%"
          paddingTop={1}
          paddingLeft={2}
          paddingRight={2}
          border={["left"]}
          borderColor={theme.error}
        >
          <text fg={theme.error} wrapMode="word">
            {"TRACE32 未就绪: " + message}
          </text>
        </box>
      )}
    </Show>
  )
}
