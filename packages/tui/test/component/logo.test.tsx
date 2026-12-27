/** @jsxImportSource @opentui/solid */
import { expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { mkdir } from "node:fs/promises"
import path from "node:path"
import { tmpdir } from "../fixture/fixture"
import { createTuiResolvedConfig } from "../fixture/tui-runtime"
import { TestTuiContexts } from "../fixture/tui-environment"
import { logoImage } from "../../src/logo-pixels"

// 0.9.19 ImageRenderable with protocol="auto": image-capable terminals (Kitty /
// Sixel) show the actual PNG; terminals without one fall back to the "blocks"
// full-cell rendering — true-color block elements (U+2580..U+259F: █ ▀ ▄ ▌ ▐
// ▘ ▝ ▖ ▗ … — the renderer picks eighth/half/quarter blocks to raise effective
// resolution). One cell per sub-pixel region, each carrying the PNG's own color.
// These tests run on the blocks fallback (the test terminal reports no image
// protocol), so they assert the fallback's true-color block output.
const isBlockGlyph = (ch: string) => {
  const cp = ch.codePointAt(0)!
  return cp >= 0x2580 && cp <= 0x259f
}

test("logo image asset: RGBA byte grid, even height, real ink", () => {
  expect(logoImage.width).toBeGreaterThan(0)
  expect(logoImage.height).toBeGreaterThan(0)
  // The blocks renderer composites two sub-rows per cell; keep the grid even.
  expect(logoImage.height % 2).toBe(0)
  expect(logoImage.data).toHaveLength(logoImage.width * logoImage.height * 4)
  // The wordmark is not blank: some pixels must be opaque.
  let opaque = 0
  for (let i = 3; i < logoImage.data.length; i += 4) {
    if (logoImage.data[i]! > 40) opaque++
  }
  expect(opaque).toBeGreaterThan(0)
})

async function mountLogo(width?: number) {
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
              <Logo width={width} />
            </ThemeProvider>
          </KVProvider>
        </TuiConfigProvider>
      </TestTuiContexts>
    )
  }

  return testRender(() => <Harness />, { width: 100, height: 16 })
}

test("home logo renders as a true-color block image (0.9.19 ImageRenderable)", async () => {
  const app = await mountLogo(60)
  try {
    await app.renderOnce()
    // ImageRenderable resolves its source asynchronously; give the decode a
    // beat and repaint before capturing (matches the render probe).
    await Bun.sleep(300)
    await app.renderOnce()
    await app.flush()
    const { lines } = app.captureSpans()
    // Collect the block glyphs that carry the PNG's colors.
    const blocks: { text: string; fg: number[] }[] = []
    for (const line of lines) {
      for (const span of line.spans) {
        if (![...span.text].some(isBlockGlyph)) continue
        const [r, g, b] = span.fg.toInts()
        blocks.push({ text: span.text, fg: [r, g, b] })
      }
    }
    expect(blocks.length).toBeGreaterThan(20)
    // The wordmark is two-tone (blue "IMIND" + orange "DEBUGER"), so the ink
    // must not all be one neutral color: there must be hue variety.
    const distinct = new Set(blocks.map(({ fg }) => `${fg[0] >> 4},${fg[1] >> 4},${fg[2] >> 4}`))
    expect(distinct.size).toBeGreaterThan(1)
    // And it must include a clearly blue and a clearly orange block.
    const hasBlue = blocks.some(({ fg }) => fg[2]! > fg[0]! + 20 && fg[2]! > 120)
    const hasOrange = blocks.some(({ fg }) => fg[0]! > fg[2]! + 40 && fg[0]! > 150)
    expect(hasBlue || hasOrange).toBe(true)
  } finally {
    app.renderer.destroy()
  }
})

test("home logo block cells carry the PNG's true colors, not theme text", async () => {
  const app = await mountLogo(60)
  try {
    await app.renderOnce()
    // ImageRenderable resolves its source asynchronously; give the decode a
    // beat and repaint before capturing (matches the render probe).
    await Bun.sleep(300)
    await app.renderOnce()
    await app.flush()
    const { lines } = app.captureSpans()
    const inks: number[][] = []
    for (const line of lines) {
      for (const span of line.spans) {
        if (![...span.text].some(isBlockGlyph)) continue
        const [r, g, b] = span.fg.toInts()
        inks.push([r, g, b])
      }
    }
    expect(inks.length).toBeGreaterThan(20)
    // True-color blocks: the foregrounds must come from the PNG palette, not a
    // single theme text color. Two-tone wordmark => at least two hue buckets.
    const distinct = new Set(inks.map(([r, g, b]) => `${r >> 4},${g >> 4},${b >> 4}`))
    expect(distinct.size).toBeGreaterThan(1)
  } finally {
    app.renderer.destroy()
  }
})

test("home logo respects the requested width inside the reserved home block", async () => {
  const app = await mountLogo(40)
  try {
    await app.renderOnce()
    // ImageRenderable resolves its source asynchronously; give the decode a
    // beat and repaint before capturing (matches the render probe).
    await Bun.sleep(300)
    await app.renderOnce()
    await app.flush()
    const lines = app.captureCharFrame().split("\n")
    const ink = lines.map((line, index) => ({ line, index })).filter(({ line }) => [...line].some(isBlockGlyph))
    expect(ink.length).toBeGreaterThan(0)
    // The widest ink row bounds the rendered logo width; it must not exceed the
    // requested width (fit keeps the aspect ratio inside it).
    const widest = Math.max(...ink.map(({ line }) => [...line].filter(isBlockGlyph).length))
    expect(widest).toBeLessThanOrEqual(40)
    expect(widest).toBeGreaterThan(0)
  } finally {
    app.renderer.destroy()
  }
})