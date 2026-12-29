// 分类：host（fork 自有品牌代码）。
import { BRAND_NAME, BRAND_VERSION } from "../brand"

const reset = "\x1b[0m"
const bold = "\x1b[1m"
const dim = "\x1b[90m"

export function sessionEpilogueHost(input: { title: string; sessionID?: string }) {
  const weak = (text: string) => `${dim}${text.padEnd(10, " ")}${reset}`
  return [
    `  ${bold}${BRAND_NAME} ${dim}v${BRAND_VERSION}${reset}`,
    "",
    `  ${weak("Session")}${bold}${input.title}${reset}`,
    // The binary name must match the parent repo's Cargo.toml, which defines
    // only `trace32-agent` and `trace32-cli` — a generic `agent` is not on
    // PATH, so the hint would send every user to `command not found`.
    `  ${weak("Continue")}${bold}trace32-agent -s ${input.sessionID}${reset}`,
    "",
  ].join("\n")
}
