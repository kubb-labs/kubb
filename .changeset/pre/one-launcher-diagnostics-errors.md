---
'@kubb/core': patch
'@kubb/cli': patch
'kubb': patch
---

Add `Diagnostics.errors`, which returns the problems that fail a generation. The `kubb` command now starts through the `@kubb/cli` launcher, so both packages share one Node.js version check and print errors the same way.
