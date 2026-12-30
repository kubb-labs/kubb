---
'@kubb/core': patch
---

Keep a file that exists when a template adds one at the same path with `ctx.addFile()`.

- The new file replaced it before, so code from an earlier plugin got lost.
