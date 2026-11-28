---
'@kubb/core': patch
'@kubb/cli': patch
---

`kubb-lock.json` is read through the config's storage, so a staging storage reads the lockfile it wrote.
