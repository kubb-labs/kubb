---
'@kubb/core': patch
'@kubb/cli': patch
'@kubb/studio': patch
---

Kubb writes `kubb.config.ts` and `kubb-lock.json` through a temporary file, so a crash or a full disk no longer leaves them truncated. A symlinked file stays a symlink.
