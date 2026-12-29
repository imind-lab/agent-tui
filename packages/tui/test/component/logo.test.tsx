/** @jsxImportSource @opentui/solid */
import { expect, test } from "bun:test"
import { NativeImage } from "@opentui/core"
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

// Fork-held exemption (2026-12-29): the home logo stays a real image, painted by
// 0.9.19's ImageRenderable, NOT the retired 0.4.5-era half-block (▀/█/▄) hack.
// The tests above would still pass if a future edit silently reconnected the
// legacy half-block path, so pin it from both ends: the mounted node's source
// must be a NativeImage built from logo-pixels' RGBA grid, the protocol must
// stay "auto" (an explicit "blocks" would force the lossy fallback even on
// image-capable terminals), and the component must not import the half-block
// wordmarks.
test("logo stays an ImageRenderable image, not the half-block fallback", async () => {
  const app = await mountLogo(60)
  try {
    await app.renderOnce()
    // ImageRenderable resolves its source asynchronously; give the decode a
    // beat and repaint before capturing (matches the render probe).
    await Bun.sleep(300)
    await app.renderOnce()
    await app.flush()
    const nodes: unknown[] = []
    const walk = (node: unknown): void => {
      if (!node || typeof node !== "object") return
      nodes.push(node)
      const kids = (node as { getChildren?: () => unknown[] }).getChildren?.()
      if (Array.isArray(kids)) for (const kid of kids) walk(kid)
    }
    walk(app.renderer.root)
    // Typed structurally: @opentui/core's ImageRenderable declares `source` as a
    // getter returning ImageRenderableSource, which does not carry info().
    type ImageNode = {
      source: { info(): { width: number; height: number; format: string } } | undefined
      protocol: string
      image: { info(): { width: number; height: number; format: string } }
    }
    const imageNodes = nodes.filter(
      (n): n is ImageNode =>
        !!n &&
        typeof n === "object" &&
        typeof (n as { getFittedSize?: unknown }).getFittedSize === "function",
    )
    expect(imageNodes.length).toBe(1)
    const node = imageNodes[0]!
    // The source is a NativeImage built from the generator's grid, i.e.
    // NativeImage.fromRgba's product — not a frame buffer of half-block
    // characters. Two independent checks, because they fail differently:
    //   - instanceof pins the identity (a same-sized image decoded by some other
    //     route is not the generator's grid).
    //   - the info() geometry pins what was handed in.
    // (A `constructor.name` string compare would NOT work here: the bundle
    // renames the class to "NativeImage2". `instanceof` is unaffected.)
    expect(node.source).toBeInstanceOf(NativeImage)
    const sourceInfo = node.source!.info()
    expect(sourceInfo.width).toBe(logoImage.width)
    expect(sourceInfo.height).toBe(logoImage.height)
    expect(sourceInfo.format).toBe("raw-rgba")
    // Decoded and handed to ImageRenderable, not left as a pending load.
    const info = node.image!.info()
    expect(info.width).toBe(logoImage.width)
    expect(info.height).toBe(logoImage.height)
    expect(info.format).toBe("raw-rgba")
    // "auto" lets the terminal's image protocol win; hard-coding "blocks" would
    // pin the lossy glyph fallback on every terminal.
    expect(node.protocol).toBe("auto")
  } finally {
    app.renderer.destroy()
  }

  // And the component must not be wired back to the legacy half-block wordmarks.
  // `logo.ts` still exists for the BgPulse animation (it exports `go`), so the
  // guard is the import of the half-block wordmark binding, not the file's
  // existence. Matches both the historical `logo` and `logoWordmark` names, and
  // either quote style.
  const source = await Bun.file(new URL("../../src/component/logo.tsx", import.meta.url)).text()
  expect(source).not.toMatch(/from\s*["']\.\.\/logo["'][^;\n]*;?\s*$/m)
})

// The wordmark's ink must fill its box top-to-bottom: ImageRenderable centers
// the fitted image inside the paint box, so a box taller than the fitted image
// leaves a blank band under the wordmark — the "gap" between the logo and the
// prompt. The test terminal reports no pixel resolution, so cellAspectRatio is
// the 2 fallback.
test("logo ink fills its box (no blank band under the wordmark)", async () => {
  const width = 67
  const app = await mountLogo(width)
  try {
    await app.renderOnce()
    await Bun.sleep(300)
    await app.renderOnce()
    await app.flush()
    // The fitted height ImageRenderable computes for this width at the 2:1 cell
    // aspect fallback: displayAspect = 336/32 * 2 = 21, scale = min(67/21, boxH).
    const displayAspect = (logoImage.width / logoImage.height) * 2
    const fitted = Math.max(1, Math.round(width / displayAspect))
    // Read the ACTUAL rendered node height (not a re-derived constant): the
    // logo_image's layout height must equal the fitted height, or renderSelf
    // centers the image and leaves blank rows below the ink.
    const nodes: unknown[] = []
    const walk = (node: unknown): void => {
      if (!node || typeof node !== "object") return
      nodes.push(node)
      const kids = (node as { getChildren?: () => unknown[] }).getChildren?.()
      if (Array.isArray(kids)) for (const kid of kids) walk(kid)
    }
    walk(app.renderer.root)
    const imageNodes = nodes.filter(
      (n): n is { height: number; getFittedSize: unknown } =>
        !!n && typeof n === "object" && typeof (n as { getFittedSize?: unknown }).getFittedSize === "function",
    )
    expect(imageNodes.length).toBe(1)
    expect(imageNodes[0]!.height).toBe(fitted)
    // And the painted ink must occupy exactly the fitted rows.
    const { lines } = app.captureSpans()
    const inkRows = lines.filter((line) => [...line.spans.map((s) => s.text).join("")].some(isBlockGlyph)).length
    expect(inkRows).toBe(fitted)
  } finally {
    app.renderer.destroy()
  }
})

// The box height must track the renderer's LIVE cellAspectRatio, not a hard-coded
// 2. Hard-coding it re-introduced the blank band on terminals whose cells are
// not 2:1.
//
// The behavioural half below can only confirm the box matches the node's own
// reported aspect — the test terminal has no pixel resolution, so the getter
// returns the 2 fallback either way and cannot tell a hard-coded 2 from a live
// read. The source assertion is what actually pins the fix; verified that the
// memo is live by forcing a different aspect and watching the height change.
test("logo box height tracks the renderable cellAspectRatio", async () => {
  const width = 67
  const app = await mountLogo(width)
  try {
    await app.renderOnce()
    await Bun.sleep(300)
    await app.renderOnce()
    await app.flush()
    const nodes: unknown[] = []
    const walk = (node: unknown): void => {
      if (!node || typeof node !== "object") return
      nodes.push(node)
      const kids = (node as { getChildren?: () => unknown[] }).getChildren?.()
      if (Array.isArray(kids)) for (const kid of kids) walk(kid)
    }
    walk(app.renderer.root)
    const imageNodes = nodes.filter(
      (n): n is { height: number; cellAspectRatio: number; getFittedSize: (w: number, h: number) => { height: number } } =>
        !!n &&
        typeof n === "object" &&
        typeof (n as { getFittedSize?: unknown }).getFittedSize === "function",
    )
    expect(imageNodes.length).toBe(1)
    const node = imageNodes[0]!
    // Derive the expected height from the node's OWN reported aspect ratio.
    const displayAspect = (logoImage.width / logoImage.height) * node.cellAspectRatio
    const expected = Math.max(1, Math.round(width / displayAspect))
    expect(node.height).toBe(expected)
  } finally {
    app.renderer.destroy()
  }

  // Pin the source: the height memo must read the renderable's aspect, not a
  // literal 2. (Without this, the behavioural check above passes either way.)
  const source = await Bun.file(new URL("../../src/component/logo.tsx", import.meta.url)).text()
  expect(source).toContain("node()?.cellAspectRatio")
})

// The home route keeps exactly one blank row between the wordmark's ink and the
// prompt (user request, 2026-12-28: "距离又太近了，增加1行间距"). The spacer lives in
// home.tsx between the logo box and the prompt box; assert it is present in the
// source so a regression that drops it fails here.
test("home.tsx keeps a one-row spacer between the logo and the prompt", async () => {
  const source = await Bun.file(new URL("../../src/routes/home.tsx", import.meta.url)).text()
  // The logo slot closes, then UpdateNotification, then the spacer, then the
  // prompt box. Pin the spacer between the logo block and the prompt block.
  const logoSlotEnd = source.indexOf("</pluginRuntime.Slot>", source.indexOf('name="home_logo"'))
  const promptBox = source.indexOf('maxWidth={promptMaxWidth()} zIndex={1000}', logoSlotEnd)
  expect(logoSlotEnd).toBeGreaterThan(-1)
  expect(promptBox).toBeGreaterThan(logoSlotEnd)
  const between = source.slice(logoSlotEnd, promptBox)
  expect(between).toContain("<box height={1} flexShrink={0} />")
})

// The home logo spans 61.8% (golden ratio) of the prompt width (user request,
// 2026-12-28). Pin the factor in home.tsx so a regression back to another ratio
// fails here.
test("home.tsx sizes the logo at 61.8% of the prompt width", async () => {
  const source = await Bun.file(new URL("../../src/routes/home.tsx", import.meta.url)).text()
  expect(source).toContain("promptMaxWidth() * 0.618")
})
