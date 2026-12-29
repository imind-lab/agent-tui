import { expect, test } from "bun:test"
import { sessionEpilogueHost } from "../../src/host/presentation"

test("formats session continuation summary", () => {
  const epilogue = sessionEpilogueHost({ title: "A session", sessionID: "ses_123" })
  expect(epilogue).toContain("A session")
  expect(epilogue).toContain("trace32-agent -s ses_123")
})

test("resume hint names a binary that actually exists", () => {
  // The parent Cargo.toml defines `trace32-agent` and `trace32-cli` only.
  // Brand neutralization once rewrote the hint to a bare `agent`, which is not
  // on PATH — every exiting user got `command not found`.
  const epilogue = sessionEpilogueHost({ title: "T", sessionID: "ses_9" })
  expect(epilogue).toContain("trace32-agent -s ses_9")
  // No bare `agent -s` variant may survive alongside it.
  expect(epilogue).not.toMatch(/(^|\s)agent -s /)
})
