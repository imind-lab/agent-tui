import { ImageRenderable, NativeImage, type ImageRenderableOptions, type RenderContext } from "@opentui/core"
import { extend } from "@opentui/solid"
import { createMemo } from "solid-js"
import { logoImage } from "../logo-pixels"

// 0.9.19: the home logo is a real image again. The generator's downsampled RGBA
// grid (logo-pixels.ts, sourced from logo.png) becomes a NativeImage that the
// official ImageRenderable paints with the terminal's image protocol — Kitty or
// Sixel where supported, the "blocks" full-cell fallback everywhere else. The
// 0.4.5-era half-block (▀/█/▄) FrameBufferRenderable hack is retired: 0.9.19
// owns true-color image rendering natively.
//
// `width` is the target width in terminal cells (the home route passes 90% of
// the prompt width); `fit` keeps the wordmark's aspect ratio inside it.

type LogoImageOptions = ImageRenderableOptions

class LogoImageRenderable extends ImageRenderable {
  constructor(ctx: RenderContext, options: LogoImageOptions = {}) {
    super(ctx, {
      ...options,
      // Decode the generator's RGBA grid once; ImageRenderable scales it to the
      // fitted cell box. "auto" lets the terminal's image protocol win where it
      // exists (Kitty / Sixel show the actual PNG); terminals without one fall
      // back to the "blocks" full-cell rendering. Hard-coding "blocks" would
      // force the lossy block-glyph fallback even on image-capable terminals.
      source: createSource(),
      fit: options.fit ?? "fit",
      protocol: options.protocol ?? "auto",
    })
  }
}

let cachedSource: NativeImage | undefined
function createSource(): NativeImage {
  if (!cachedSource) {
    cachedSource = NativeImage.fromRgba(
      new Uint8Array(logoImage.data),
      logoImage.width,
      logoImage.height,
      logoImage.width * 4,
    )
  }
  return cachedSource
}

declare module "@opentui/solid" {
  interface OpenTUIComponents {
    logo_image: typeof LogoImageRenderable
  }
}

extend({ logo_image: LogoImageRenderable })

export function Logo(props: { width?: number } = {}) {
  // Static logo: paint once per layout change, not every frame.
  const width = createMemo(() => (typeof props.width === "number" ? props.width : logoImage.width))
  // Declare the box at the height ImageRenderable actually fits the image to,
  // not the source aspect ratio. renderSelf centers the fitted image inside the
  // paint box, so a box taller than the fitted image leaves a blank band under
  // the wordmark (the "gap" above the prompt). The fitted height at the 2:1 cell
  // aspect fallback is width / (sourceAspect * 2); the clamp keeps it >= 1.
  const height = createMemo(() => {
    const w = width()
    const displayAspect = (logoImage.width / logoImage.height) * 2
    return Math.max(1, Math.round(w / displayAspect))
  })
  return <logo_image width={width()} height={height()} />
}