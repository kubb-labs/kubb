---
'@kubb/core': patch
'@kubb/cli': patch
'@kubb/studio': patch
---

Write `kubb.config.ts` and `kubb-lock.json` through a temporary file that is renamed into place. A crash or a full disk during `kubb add`, `kubb remove`, a Studio config save, or a generation no longer leaves a truncated file. Storages get an `atomic` option on `writeItem` for this, which `fsStorage` honors.
