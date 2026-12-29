"""Generate the ImindDebugger home logo as a true-color PNG + terminal image asset.

Renders the two-tone wordmark "Imind" (cool blue) + "Debugger" (warm orange)
with PIL at high resolution, saves a real PNG (`logo.png`, the canonical
image), downsamples it to a terminal-cell RGBA grid, and writes
`src/logo-pixels.ts` exporting `logoImage`:

  logoImage = { width, height, data }   # data: RGBA8 bytes, row-major, width*height*4

The component feeds that grid to @opentui/core's `ImageRenderable` via
`NativeImage.fromRgba`, with `protocol: "auto"`: image-capable terminals
(Kitty / Sixel) display the PNG itself, and terminals without an image
protocol fall back to the renderer's full-cell true-color block rendering
(U+2580..U+259F). The 0.4.5-era half-block (▀/█/▄) FrameBufferRenderable
hack this script used to target is retired — 0.9.19 renders true-color
images natively.

Usage:
  python3 scripts/generate-logo-pixels.py             # write logo.png + src/logo-pixels.ts
  python3 scripts/generate-logo-pixels.py --preview   # stderr preview only, write nothing
"""

import argparse
import sys

from PIL import Image, ImageDraw, ImageFont

FONT_CANDIDATES = [
    "/System/Library/Fonts/HelveticaNeue.ttc",
    "/System/Library/Fonts/SFNS.ttf",
    "/System/Library/Fonts/SFNSMono.ttf",
    "/System/Library/Fonts/Menlo.ttc",
    "/Library/Fonts/Arial Unicode.ttf",
]

LEFT_TEXT = "Imind"
RIGHT_TEXT = "Debugger"
# Two-tone wordmark: left cooler, right warmer (pure white would merge into the
# terminal text and lose the wordmark shape).
LEFT_RGB = (96, 165, 250)
RIGHT_RGB = (251, 146, 60)

# Terminal-cell grid the wordmark is downsampled to. Raised from 168x16 to
# 336x32 (2026-12-28, user report: the logo looked blurry): at 168x16 the
# thin letter strokes collapsed into color blobs even before the blocks
# protocol resampled them again, so the wordmark was unrecognizable. Doubling
# both axes keeps every stroke at least a cell wide. Must stay even in height
# (the blocks renderer composites two sub-rows per cell).
COLS = 336
HEIGHT = 32
FONT_SIZE = 400
# No gap between the two words: the user asked to drop the space between the
# logo words (2026-12-28), so "Imind" and "Debugger" sit flush.
GAP_RATIO = 0.0

HEADER = '''/**
 * 首页 logo：ImindDebugger 字标的真彩色像素数据（由 scripts/generate-logo-pixels.py 生成）。
 *
 * 数据是 logo.png 降采样到终端格后的 RGBA8 字节（行优先，width*height*4）。
 * 组件把这份网格经 NativeImage.fromRgba 交给 @opentui/core 的 ImageRenderable，
 * protocol="auto"：支持图像协议的终端（Kitty / Sixel）直接显示 PNG 本身，
 * 不支持的终端回退到渲染器的整格真彩色块绘制（U+2580..U+259F）。
 * 重新生成：cd packages/tui && python3 scripts/generate-logo-pixels.py
 */

export const logoImage = {
  width: %d,
  height: %d,
  data: [
'''


def load_font(size: int) -> ImageFont.FreeTypeFont:
    for path in FONT_CANDIDATES:
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            continue
    raise SystemExit(f"no usable font found in: {FONT_CANDIDATES}")


def render_image() -> Image.Image:
    """Render the two-tone wordmark at high res and downsample to (COLS, HEIGHT)."""
    font = load_font(FONT_SIZE)
    left_bbox = font.getbbox(LEFT_TEXT)
    right_bbox = font.getbbox(RIGHT_TEXT)
    left_w = left_bbox[2] - left_bbox[0]
    right_w = right_bbox[2] - right_bbox[0]
    gap = int(FONT_SIZE * GAP_RATIO)
    left_h = left_bbox[3] - left_bbox[1]
    right_h = right_bbox[3] - right_bbox[1]

    canvas = Image.new("RGBA", (int(left_w + gap + right_w), int(max(left_h, right_h))), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    draw.text((-left_bbox[0], -left_bbox[1]), LEFT_TEXT, fill=(*LEFT_RGB, 255), font=font)
    draw.text(
        (left_w + gap - right_bbox[0], -right_bbox[1]),
        RIGHT_TEXT,
        fill=(*RIGHT_RGB, 255),
        font=font,
    )
    # Check the bbox BEFORE cropping: Pillow's crop(None) returns the full
    # image, not None, so `if canvas is None` after the crop could never fire
    # and a font that renders nothing would silently overwrite a good logo
    # with an all-transparent one.
    bbox = canvas.getbbox()
    if bbox is None:
        raise SystemExit("font render produced empty image")
    canvas = canvas.crop(bbox)
    # BOX (area-average) downsampling keeps each terminal cell a clean block of
    # one color; LANCZOS ringing would speckle the rendered image with stray
    # pixels that survive into every terminal that displays it.
    return canvas.resize((COLS, HEIGHT), Image.BOX)


def to_bytes(img: Image.Image) -> bytes:
    return img.tobytes("raw", "RGBA")


def preview(img: Image.Image) -> None:
    ramp = " .:-=+*#%@"

    def lum(pixel) -> float:
        r, g, b, a = pixel
        return (0.299 * r + 0.587 * g + 0.114 * b) / 255.0 * (a / 255.0)

    width, height = img.size
    for y in range(0, height, 2):
        line = []
        for x in range(width):
            top = lum(img.getpixel((x, y)))
            bottom = lum(img.getpixel((x, y + 1))) if y + 1 < height else 0.0
            level = max(top, bottom)
            line.append(ramp[min(len(ramp) - 1, int(level * len(ramp)))])
        print("".join(line), file=sys.stderr)
    print(f"{width}x{height} sub-rows ({width} cols x {height // 2} cell rows)", file=sys.stderr)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--preview", action="store_true", help="preview on stderr, write nothing")
    args = parser.parse_args()

    img = render_image()
    if args.preview:
        preview(img)
        return 0

    img.save("logo.png")
    data = to_bytes(img)
    rows = ",\n".join(
        "    " + ", ".join(str(b) for b in data[i : i + 16])
        for i in range(0, len(data), 16)
    )
    header = HEADER % (img.width, img.height)
    with open("src/logo-pixels.ts", "w", encoding="utf-8") as handle:
        handle.write(header + rows + ",\n  ],\n}\n")
    print(f"wrote logo.png and src/logo-pixels.ts ({img.width}x{img.height})", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())