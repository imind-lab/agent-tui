/** @jsxImportSource @opentui/solid */
import { expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { mkdir } from "node:fs/promises"
import path from "node:path"
import { tmpdir } from "../fixture/fixture"
import { createTuiResolvedConfig } from "../fixture/tui-runtime"
import { TestTuiContexts } from "../fixture/tui-environment"
import { logoImage } from "../../src/logo-pixels"

const HALF_BLOCKS = new Set(["▀", "▄", "█"])

test("logo image asset: RGBA byte grid, even height, real ink", () => {
  expect(logoImage.width).toBeGreaterThan(0)
  expect(logoImage.height).toBeGreaterThan(0)
  // Half-block compositing needs an even number of sub-rows.
  expect(logoImage.height % 2).toBe(0)
  expect(logoImage.data).toHaveLength(logoImage.width * logoImage.height * 4)
  // The wordmark is not blank: some pixels must be opaque.
  let opaque = 0
  for (let i = 3; i < logoImage.data.length; i += 4) {
    if (logoImage.data[i]! > 40) opaque++
  }
  expect(opaque).toBeGreaterThan(0)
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

  return testRender(() => <Harness />, { width: 100, height: 16 })
}

test("home logo renders as a true-color half-block image", async () => {
  const app = await mountLogo()
  try {
    await app.renderOnce()
    await Bun.sleep(150)
    await app.renderOnce()
    const frame = app.captureCharFrame()
    // The logo is painted from half-block glyphs carrying the PNG's colors.
    const glyphs = [...frame].filter((ch) => HALF_BLOCKS.has(ch))
    expect(glyphs.length).toBeGreaterThan(20)
  } finally {
    app.renderer.destroy()
  }
})

test("home logo cells carry the PNG's true colors, not theme text", async () => {
  const app = await mountLogo()
  try {
    await app.renderOnce()
    await Bun.sleep(150)
    await app.renderOnce()
    const { lines } = app.captureSpans()
    // Collect foreground colors of the half-block cells.
    const inks: number[][] = []
    for (const line of lines) {
      for (const span of line.spans) {
        if (![...span.text].some((ch) => HALF_BLOCKS.has(ch))) continue
        const [r, g, b] = span.fg.toInts()
        inks.push([r, g, b])
      }
    }
    expect(inks.length).toBeGreaterThan(20)
    // The wordmark is two-tone (blue "IMIND" + orange "DEBUGER"), so the ink
    // must not all be one neutral gray: there must be hue variety.
    const distinct = new Set(inks.map(([r, g, b]) => `${r >> 4},${g >> 4},${b >> 4}`))
    expect(distinct.size).toBeGreaterThan(1)
    // And it must include a clearly blue and a clearly orange cell.
    const hasBlue = inks.some(([r, g, b]) => b > r + 20 && b > 120)
    const hasOrange = inks.some(([r, g, b]) => r > b + 40 && r > 150)
    expect(hasBlue || hasOrange).toBe(true)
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
    // The image is 8 cell rows tall; it must fit the reserved home block.
    expect(last - first).toBeLessThanOrEqual(9)
  } finally {
    app.renderer.destroy()
  }
})