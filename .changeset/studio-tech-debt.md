---
'@kubb/studio': patch
'@kubb/mcp': patch
'@kubb/claude-plugin': patch
---

Fix several problems in Studio, the MCP server, and the Claude Code plugin.

- An agent now ignores the `managed` flag from Kubb Studio unless the host started it as a managed agent, and warns about it.
- A URL or git input that Studio saved into the config is checked for public addresses again when a generation fetches it.
- A reconnect hashes the output folder first and copies it into the cache only when no earlier copy matches.
- Waiting for a snapshot that Studio accepted now retries a poll that fails or times out, until the five-minute limit.
- Pairing refuses a verification link that is not an `https` URL or plain `http` on this machine.
- The error for a token refresh that timed out now says Studio may have rotated the token and the agent may need to pair again.
- A generation index entry without a whole `output` is skipped instead of failing a later generation.
- `kubb_diff` is no longer marked read-only, since it runs the config file.
- The MCP tools only run a config file named like a Kubb config, such as `kubb.config.ts` or `.kubbrc.ts`.
- The Claude Code plugin starts the MCP server with `npx --no-install kubb mcp`, so it never downloads `kubb`.
- The Claude Code plugin warns about a missing Kubb CLI only in a project that has a Kubb config or a `kubb` dependency.
