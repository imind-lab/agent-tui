import { RGBA, TextAttributes } from "@opentui/core"
import { For, type JSX } from "solid-js"
import { tint, useTheme } from "../context/theme"
import { logoWordmark } from "../logo"

// Half-block "image" pixels: each matrix cell is one terminal cell painted as
// a full block, top half, or bottom half (the generator downsamples a font
// rasterization into these levels, so the wordmark renders like an image).
const GLYPHS: Record<string, string> = {
  "#": "█",
  "=": "▀",
  "-": "▄",
}

export function Logo() {
  const { theme } = useTheme()

  const renderRow = (leftLine: string, rightLine: string, leftFg: RGBA, rightFg: RGBA) => {
    const shadow = tint(theme.background, leftFg, 0.25)
    const cells = (line: string, fg: RGBA, bold: boolean): JSX.Element[] =>
      Array.from(line).map((mark) => {
        const glyph = GLYPHS[mark]
        return (
          <text
            fg={fg}
            bg={shadow}
            attributes={bold ? TextAttributes.BOLD : undefined}
            selectable={false}
          >
            {glyph ?? " "}
          </text>
        )
      })
    return (
      <box flexDirection="row">
        <box flexDirection="row">{cells(leftLine, leftFg, false)}</box>
        <box flexDirection="row">{cells(rightLine, rightFg, true)}</box>
      </box>
    )
  }

  return (
    <box>
      <For each={logoWordmark.left}>
        {(line, index) =>
          renderRow(line, logoWordmark.right[index()] ?? "", theme.textMuted, theme.text)
        }
      </For>
    </box>
  )
}