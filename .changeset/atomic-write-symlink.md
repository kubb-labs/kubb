---
'@kubb/cli': patch
'@kubb/core': patch
'@kubb/studio': patch
---

Keep a symlinked `kubb.config.ts` or `kubb-lock.json` a symlink when Kubb rewrites it. The new content goes to the file the link points at.
