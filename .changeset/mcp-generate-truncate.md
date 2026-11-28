---
'@kubb/mcp': patch
---

Cap the `kubb_generate` response at 30,000 characters, like the tools that run the `kubb` CLI. A long response keeps the diagnostics first and ends with an `[Output cut: ...]` notice.
