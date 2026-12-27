import { expect, test } from "bun:test"
import { destroyRenderer, safeTerminalTitle } from "../../src/util/renderer"

test("clears the terminal title before destroying the renderer", () => {
  const calls: string[] = []
  destroyRenderer({
    isDestroyed: false,
    setTerminalTitle(title) {
      calls.push(`title:${title}`)
    },
    destroy() {
      calls.push("destroy")
    },
  })
  expect(calls).toEqual(["title:", "destroy"])
})

test("still clears the title after renderer destruction", () => {
  const calls: string[] = []
  destroyRenderer({
    isDestroyed: true,
    setTerminalTitle(title) {
      calls.push(`title:${title}`)
    },
    destroy() {
      calls.push("destroy")
    },
  })
  expect(calls).toEqual(["title:"])
})

test("survives setTerminalTitle throwing after the session closed (0.9.19 InvalidPhase)", () => {
  const calls: string[] = []
  destroyRenderer({
    isDestroyed: false,
    setTerminalTitle(_title) {
      calls.push("title")
      throw new Error("NativeError: ot_session_control failed: InvalidPhase")
    },
    destroy() {
      calls.push("destroy")
    },
  })
  // The title clear is best-effort; a closed session must not block teardown.
  expect(calls).toEqual(["title", "destroy"])
})

test("safeTerminalTitle sets the title when the session is open", () => {
  const calls: string[] = []
  safeTerminalTitle(
    {
      setTerminalTitle(title) {
        calls.push(title)
      },
    },
    "OC | session",
  )
  expect(calls).toEqual(["OC | session"])
})

test("safeTerminalTitle swallows InvalidPhase after the session closed", () => {
  let threw = false
  safeTerminalTitle(
    {
      setTerminalTitle() {
        throw new Error("NativeError: ot_session_control failed: InvalidPhase")
      },
    },
    "OpenCode",
  )
  try {
    // reaches here only if safeTerminalTitle did not rethrow
  } catch {
    threw = true
  }
  expect(threw).toBe(false)
})
