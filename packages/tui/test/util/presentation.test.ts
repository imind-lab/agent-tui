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

test("the session route calls the host epilogue, not the upstream one", () => {
  // Wiring guard for the one line the upgrade handbook (README 第 2 段) calls
  // most fragile. `util/presentation.ts` is a byte-identical upstream copy with
  // zero production importers; the brand only reaches users because
  // `routes/session/index.tsx` imports the host version. An upstream upgrade
  // that reverts this import to `util/presentation` compiles, typechecks, and
  // passes every behavioural test — the regression is silent. The tests above
  // call the host module directly, so they cannot see who imports it; this one
  // reads the source text instead (same pattern as logo.test.tsx).
  const source = Bun.file(new URL("../../src/routes/session/index.tsx", import.meta.url))
  return source.text().then((src: string) => {
    expect(src).toContain('import { sessionEpilogueHost } from "../../host/presentation"')
    // The call site must use the host symbol too, not just the import.
    expect(src).toContain("sessionEpilogueHost({")
    // No stray import of the upstream symbol may reappear alongside it.
    expect(src).not.toMatch(/import\s*\{[^}]*\bsessionEpilogue\b[^}]*\}\s*from\s*"\.\.\/\.\.\/util\/presentation"/)
  })
})
