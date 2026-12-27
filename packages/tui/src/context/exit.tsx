import { createSimpleContext } from "./helper"

// `exiting` is set on the function right before the renderer is torn down, so
// scoped cleanup (e.g. the session route clearing its epilogue) can tell a real
// navigation away from the app shutting down and keep exit-time state alive.
export type Exit = ((reason?: unknown) => void) & { exiting?: boolean }

export const { use: useExit, provider: ExitProvider } = createSimpleContext({
  name: "Exit",
  init: (input: { exit: Exit }) => input.exit,
})
