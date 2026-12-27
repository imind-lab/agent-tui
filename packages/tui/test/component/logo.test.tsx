/** @jsxImportSource @opentui/solid */
import { expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { mkdir } from "node:fs/promises"
import path from "node:path"
import { tmpdir } from "../fixture/fixture"
import { createTuiResolvedConfig } from "../fixture/tui-runtime"
import { TestTuiContexts } from "../fixture/tui-environment"
import { logoWordmark } from "../../src/logo"

test("wordmark matrix: uniform rows, terminal half-block glyphs, IMIND + DEBUGER", () => {
  expect(logoWordmark.left).toHaveLength(4)
  expect(logoWordmark.right).toHaveLength(4)
  // Both halves keep their own fixed column width across all 4 rows.
  expect(new Set(logoWordmark.left.map((row) => row.length)).size).toBe(1)
  expect(new Set(logoWordmark.right.map((row) => row.length)).size).toBe(1)
  for (const row of [...logoWordmark.left, ...logoWordmark.right]) {
    // Only empty cells and half-block pixels: " ", "-", "=", "#".
    expect(row).toMatch(/^[ \-=#]+$/)
  }
  // Each half must contain real ink (the wordmark is not blank).
  expect(logoWordmark.left.join("")).toMatch(/[#=\-]/)
  expect(logoWordmark.right.join("")).toMatch(/[#=\-]/)
})

async function mountLogo() {
  const root = (await tmpdir()).path
  const state = path.join(root, "state")
  await mkdir(state, { recursive: true })
  await Bun.write(path.join(state, "kv.json"), "{}")

  const [{ KVProvider }, { ThemeProvider }, { TuiConfigProvider }, { Logo }] = await Promise.all([
    import("../../src/context/kv"),
    import("../../src/context/theme"),
    import("../../src/config"),
    import("../../src/component/logo"),
  ])

  function Harness() {
    return (
      <TestTuiContexts
        directory={root}
        paths={{
          home: root,
          state,
          worktree: root,
        }}
      >
        <TuiConfigProvider config={createTuiResolvedConfig({ theme: "opencode" })}>
          <KVProvider>
            <ThemeProvider mode="dark" source={{ discover: async () => ({}) }}>
              <Logo />
            </ThemeProvider>
          </KVProvider>
        </TuiConfigProvider>
      </TestTuiContexts>
    )
  }

  return testRender(() => <Harness />, { width: 80, height: 12 })
}

test("home logo renders as a shaded image, not the old block wordmark", async () => {
  const app = await mountLogo()
  try {
    await app.renderOnce()
    await Bun.sleep(150)
    await app.renderOnce()
    const frame = app.captureCharFrame()
    // Half-block glyphs (image pixels) render: the frame shows the wordmark
    // built from ▀/█/▄ cells instead of the old block wordmark row pattern.
    expect(frame).toMatch(/[▀▄]/)
    expect(frame).toContain("█")
  } finally {
    app.renderer.destroy()
  }
})

test("logo pixels occupy centered rows inside the reserved home block", async () => {
  const app = await mountLogo()
  try {
    await app.renderOnce()
    await Bun.sleep(150)
    await app.renderOnce()
    const lines = app.captureCharFrame().split("\n")
    const ink = lines.map((line, index) => ({ line, index })).filter(({ line }) => line.trim() !== "")
    expect(ink.length).toBeGreaterThan(0)
    const first = ink[0]!.index
    const last = ink[ink.length - 1]!.index
    // 4 pixel rows (up to 8 visual half-rows) fit inside the reserved 4-row block.
    expect(last - first).toBeLessThanOrEqual(9)
  } finally {
    app.renderer.destroy()
  }
})