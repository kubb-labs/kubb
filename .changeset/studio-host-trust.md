---
'@kubb/studio': patch
'@kubb/mcp': patch
'@kubb/claude-plugin': patch
---

Let the host, not Kubb Studio, decide whether an agent runs in managed mode.

- An input Studio saved is checked for a private address again when a generation fetches it.
- The MCP tools only run a file named like a Kubb config, such as `kubb.config.ts`.
- The Claude Code plugin never downloads `kubb`, and stays quiet in projects without it.
