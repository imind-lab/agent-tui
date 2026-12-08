import { expect, mock, test } from "bun:test"
import { createTestRenderer } from "@opentui/core/testing"
import { Effect } from "effect"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { Global } from "@opencode-ai/core/global"
import { createTuiResolvedConfig } from "./fixture/tui-runtime"
import { createEventSource, createFetch, directory } from "./fixture/tui-sdk"
import type { GlobalEvent } from "@opencode-ai/sdk/v2"

const CONNECT_DIALOG = "Connect a provider"

test("model not configured: backend tui.command.execute provider.connect opens the connect dialog", async () => {
  const setup = await createTestRenderer({ width: 120, height: 30, useThread: false })
  const core = await import("@opentui/core")
  mock.module("@opentui/core", () => ({ ...core, createCliRenderer: async () => setup.renderer }))
  const events = createEventSource()
  const calls = createFetch() // empty providers / no model, like a fresh install
  let started!: () => void
  const ready = new Promise<void>((resolve) => {
    started = resolve
  })

  try {
    const { run } = await import("../src/app")
    const task = Effect.runPromise(
      run({
        url: "http://test",
        directory,
        config: createTuiResolvedConfig({ plugin_enabled: {} }),
        fetch: calls.fetch,
        events: events.source,
        args: {},
        pluginHost: {
          async start() {
            started()
          },
          async dispose() {},
        },
      }).pipe(Effect.provide(AppNodeBuilder.build(Global.node))),
    )
    await ready
    await setup.waitForFrame((f) => f.length > 0, { maxPasses: 60 })

    // Repro the reported symptom first: before the command event, no connect
    // dialog is up (so an empty-provider auto-open is NOT masking the path).
    expect(setup.captureCharFrame()).not.toContain(CONNECT_DIALOG)

    events.emit({
      payload: { id: "evt-nomodel-1", type: "tui.command.execute", properties: { command: "provider.connect" } },
      directory,
    } as GlobalEvent)

    const frame = await setup.waitForFrame((f) => f.includes(CONNECT_DIALOG), { maxPasses: 60 })
    expect(frame).toContain(CONNECT_DIALOG)
  } finally {
    if (!setup.renderer.isDestroyed) setup.renderer.destroy()
    mock.restore()
  }
})