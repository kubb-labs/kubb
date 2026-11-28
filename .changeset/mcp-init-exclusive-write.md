---
'@kubb/mcp': patch
---

Create `kubb.config.ts` in `kubb_init` with an exclusive write, so a config another process creates at the same moment is never overwritten.
