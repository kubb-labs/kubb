---
'@kubb/mcp': patch
---

Clear the 10-minute timeout when the `kubb` CLI fails to start, so a failed spawn no longer keeps the MCP server's event loop busy or signals a process that never ran.
