---
'@kubb/mcp': patch
---

MCP server fixes:

- A `kubb` CLI that fails to start no longer leaves the 10-minute timer running.
- `kubb_generate` returns at most 30,000 characters, with the diagnostics first.
- `kubb_init` never overwrites a `kubb.config.ts` another process creates at the same moment.
