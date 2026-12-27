"""Generate the ImindDebugger home logo as a terminal half-block image.

Renders "IMIND" + "DEBUGER" with PIL (system font), downsamples to terminal
cells, and writes `src/logo.ts` exporting `logoWordmark` (left/right halves,
one char per terminal cell):

  " " -> empty (cell untouched)   "#" -> full block U+2588
  "=" -> top half U+2580          "-" -> bottom half U+2584

Usage:
  python3 scripts/generate-logo-pixels.py             # write src/logo.ts
  python3 scripts/generate-logo-pixels.py --preview   # stderr preview only
"""

import argparse
import sys

from PIL import Image, ImageDraw, ImageFont

FONT_CANDIDATES = [
    "/System/Library/Fonts/SFNSMono.ttf",
    "/System/Library/Fonts/Menlo.ttc",
    "/Library/Fonts/Arial Unicode.ttf",
]

LEFT_TEXT = "IMIND"
RIGHT_TEXT = "DEBUGER"
ROWS = 4  # terminal cell rows; half-block chars give 8 visual levels
# Ink coverage thresholds -> glyph (first match wins; last bucket is the rest).
THRESHOLDS = ((0.22, " "), (0.5, "-"), (0.78, "="), (9.9, "#"))
# Column widths of each half; 2-column gap between them (TOTAL = 30 + 2 + 34).
LEFT_COLS = 30
RIGHT_COLS = 34
FONT_SIZE = 96
STROKE = 4  # fatten glyphs so 4-row downsample keeps strokes solid

HEADER = '''/**
 * 首页 logo：ImindDebugger 字标的「图片化」像素矩阵（半块字符渲染）。
 *
 * 由 scripts/generate-logo-pixels.py 生成（PIL 字体栅格化 → 降采样到终端格）；
 * 每个字符对应一个终端格：
 *   " " 空格=留白  "#"=满前景(U+2588)  "="=上半格(U+2580)  "-"=下半格(U+2584)
 * left = "IMIND"（弱色系），right = "DEBUGER"（强色系），组件按主题着色。
 * 重新生成：cd packages/tui && python3 scripts/generate-logo-pixels.py
 */

export const logoWordmark = {
'''


def load_font(size: int) -> ImageFont.FreeTypeFont:
    for path in FONT_CANDIDATES:
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            continue
    raise SystemExit(f"no usable font found in: {FONT_CANDIDATES}")


def render_rows(text: str, target_width: int) -> list[str]:
    """Render `text` downsampled to exactly `target_width` columns and ROWS rows."""
    font = load_font(FONT_SIZE)
    bbox = font.getbbox(text, stroke_width=STROKE)
    width = int(bbox[2] - bbox[0]) + 2 * STROKE
    height = int(bbox[3] - bbox[1]) + 2 * STROKE
    img = Image.new("L", (width, height), 0)
    ImageDraw.Draw(img).text(
        (STROKE - int(bbox[0]), STROKE - int(bbox[1])),
        text,
        fill=255,
        font=font,
        stroke_width=STROKE,
    )
    cropped = img.crop(img.getbbox())
    if cropped is None:
        raise SystemExit(f"font render produced empty image for {text!r}")
    # Terminal cells are ~2:1 (h:w); a fixed cell width keeps both halves at
    # the same letter scale.
    img = cropped.resize((target_width, ROWS), Image.LANCZOS)

    rows: list[str] = []
    for y in range(ROWS):
        line: list[str] = []
        for x in range(target_width):
            pixel = img.getpixel((x, y))
            value = pixel / 255.0 if isinstance(pixel, int) else 0.0
            line.append(next(ch for limit, ch in THRESHOLDS if value < limit))
        rows.append("".join(line))
    return rows


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--preview", action="store_true", help="preview on stderr, write nothing")
    args = parser.parse_args()

    left = render_rows(LEFT_TEXT, LEFT_COLS)
    right = render_rows(RIGHT_TEXT, RIGHT_COLS)

    if args.preview:
        gap = " " * 2
        for row_left, row_right in zip(left, right):
            print(row_left + gap + row_right, file=sys.stderr)
        print(f"size: {LEFT_COLS + 2 + RIGHT_COLS}x{ROWS}", file=sys.stderr)
        return 0

    def block(rows: list[str], name: str) -> str:
        lines = ",\n".join(f'    "{row}"' for row in rows)
        return f"  {name}: [\n{lines},\n  ],\n"

    out = HEADER + block(left, "left") + "\n" + block(right, "right") + "}\n"
    with open("src/logo.ts", "w", encoding="utf-8") as handle:
        handle.write(out)
    print(f"wrote src/logo.ts ({LEFT_COLS + 2 + RIGHT_COLS}x{ROWS})", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())