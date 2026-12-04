---
'@kubb/cli': minor
'kubb': minor
---

Remove the `kubb mcp` command and the `@kubb/mcp` package. An AI coding agent with a shell, such as Claude Code, Cursor, or Codex, runs `kubb generate` and `kubb validate` directly, and Kubb prints the `agent` report for it. Clients without a shell, such as Claude Desktop or Claude on the web, can run Kubb through the [Kubb Studio connector](https://kubb.dev/docs/5.x/ai/studio).

The Kubb Claude Code plugin is removed too, with its `/kubb:` commands, skills, and agent. Claude Code runs the `kubb` CLI directly, and reads the Kubb docs through Context7 or `llms.txt`.

To migrate, uninstall the plugin with `/plugin uninstall kubb`, remove the `kubb` entry from your MCP client config, such as `.mcp.json` or `claude_desktop_config.json`, and uninstall `@kubb/mcp` if you added it yourself.
