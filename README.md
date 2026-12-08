# agent-tui

Vendored opencode TUI (v1.19.5), extracted as a standalone workspace for the
trace32-agent front end. The tree is intentionally kept close to upstream;
customization work lives on top of this extraction.

## Workspace packages

- `packages/opencode` — CLI entry point (including the direct NDJSON transport)
- `packages/tui` — TUI UI layer (Solid + @opentui)
- `packages/core` — core logic, database, session management
- `packages/sdk` — SDK (`packages/sdk/js`)
- `packages/plugin`, `packages/ui`, plus the remaining upstream packages

## Bootstrap

Requires bun 1.4.4 (see `packageManager` in `package.json`).

```bash
bun install
bun --cwd packages/opencode src/index.ts --version
```

## License

MIT — see `LICENSE` (opencode upstream license).