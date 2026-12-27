import type { CliRenderer } from "@opentui/core"

type TitleSetter = Pick<CliRenderer, "setTerminalTitle">

// 0.9.19: setTerminalTitle goes through the native session control, which
// throws InvalidPhase once the session is closed (route changes that land after
// teardown, SIGHUP/exit paths). Setting the title is best-effort; never let it
// break the caller.
export function safeTerminalTitle(renderer: TitleSetter, title: string) {
  try {
    renderer.setTerminalTitle(title)
  } catch {
    // session already closed — nothing to set
  }
}

export function destroyRenderer(renderer: Pick<CliRenderer, "isDestroyed" | "setTerminalTitle" | "destroy">) {
  safeTerminalTitle(renderer, "")
  if (renderer.isDestroyed) return
  renderer.destroy()
}
