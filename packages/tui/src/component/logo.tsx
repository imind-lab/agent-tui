import { FrameBufferRenderable, type OptimizedBuffer, type RenderContext, type RenderableOptions } from "@opentui/core"
import { extend } from "@opentui/solid"
import { logoImage } from "../logo-pixels"

// True-color half-block "image" pixels: the generator downsamples the logo PNG
// to a sub-row grid (2 sub-rows per terminal cell); each cell is painted as a
// top half block (▀), bottom half block (▄), or full block (█) carrying the
// PNG's own RGB color, so the home screen shows the image itself.
const SPACE = 0x20
const UPPER_HALF = 0x2580 // ▀
const LOWER_HALF = 0x2584 // ▄
const FULL_BLOCK = 0x2588 // █
const ALPHA_THRESHOLD = 40

type LogoImageOptions = RenderableOptions<FrameBufferRenderable>

class LogoImageRenderable extends FrameBufferRenderable {
  private imageWidth: number
  private imageHeight: number
  private data: Uint8Array
  private cellRows: number

  constructor(ctx: RenderContext, options: LogoImageOptions = {}) {
    const width = typeof options.width === "number" ? options.width : logoImage.width
    const height = typeof options.height === "number" ? options.height : logoImage.height / 2
    super(ctx, {
      ...options,
      width,
      height,
      live: options.live ?? false,
      respectAlpha: false,
    })
    this.imageWidth = logoImage.width
    this.imageHeight = logoImage.height
    this.data = new Uint8Array(logoImage.data)
    this.cellRows = Math.floor(this.imageHeight / 2)
  }

  protected override renderSelf(buffer: OptimizedBuffer): void {
    if (!this.visible || this.isDestroyed) return
    this.paint(this.frameBuffer)
    super.renderSelf(buffer)
  }

  private paint(frameBuffer: OptimizedBuffer) {
    const buffers = frameBuffer.buffers
    const { char, fg, bg } = buffers
    const width = frameBuffer.width
    const height = frameBuffer.height

    // Clear to spaces with a neutral background so untouched cells don't bleed.
    char.fill(SPACE)
    for (let i = 0; i < char.length; i++) {
      fg[i * 4] = 0
      fg[i * 4 + 1] = 0
      fg[i * 4 + 2] = 0
      fg[i * 4 + 3] = 255
      bg[i * 4] = 0
      bg[i * 4 + 1] = 0
      bg[i * 4 + 2] = 0
      bg[i * 4 + 3] = 255
    }

    const drawWidth = Math.min(width, this.imageWidth)
    const drawHeight = Math.min(height, this.cellRows)
    for (let cy = 0; cy < drawHeight; cy++) {
      for (let cx = 0; cx < drawWidth; cx++) {
        const topY = cy * 2
        const bottomY = cy * 2 + 1
        const top = this.pixel(cx, topY)
        const bottom = bottomY < this.imageHeight ? this.pixel(cx, bottomY) : null
        const cell = cy * width + cx
        if (top === null && bottom === null) continue
        if (top !== null && bottom !== null) {
          char[cell] = FULL_BLOCK
          this.setColor(fg, cell, top, bottom)
        } else if (top !== null) {
          char[cell] = UPPER_HALF
          this.setColor(fg, cell, top, null)
        } else {
          char[cell] = LOWER_HALF
          this.setColor(fg, cell, null, bottom)
        }
      }
    }
  }

  private pixel(x: number, y: number): [number, number, number, number] | null {
    const offset = (y * this.imageWidth + x) * 4
    const alpha = this.data[offset + 3]!
    if (alpha <= ALPHA_THRESHOLD) return null
    return [this.data[offset]!, this.data[offset + 1]!, this.data[offset + 2]!, alpha]
  }

  private setColor(target: Uint16Array, cell: number, top: readonly number[] | null, bottom: readonly number[] | null) {
    if (top && bottom) {
      // Average the two sub-rows for a full-block cell.
      const weight = top[3]! + bottom[3]!
      target[cell * 4] = Math.round((top[0]! * top[3]! + bottom[0]! * bottom[3]!) / weight)
      target[cell * 4 + 1] = Math.round((top[1]! * top[3]! + bottom[1]! * bottom[3]!) / weight)
      target[cell * 4 + 2] = Math.round((top[2]! * top[3]! + bottom[2]! * bottom[3]!) / weight)
      target[cell * 4 + 3] = 255
      return
    }
    const px = top ?? bottom
    if (!px) return
    target[cell * 4] = px[0]!
    target[cell * 4 + 1] = px[1]!
    target[cell * 4 + 2] = px[2]!
    target[cell * 4 + 3] = 255
  }
}

declare module "@opentui/solid" {
  interface OpenTUIComponents {
    logo_image: typeof LogoImageRenderable
  }
}

extend({ logo_image: LogoImageRenderable })

export function Logo() {
  // Keep the renderable at the PNG's native cell grid; the home route reserves
  // a matching block. `live` stays false: the logo is static, so it only needs
  // to paint once per layout/theme change rather than every frame.
  return <logo_image width={logoImage.width} height={logoImage.height / 2} />
}
