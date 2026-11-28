---
'@kubb/core': patch
---

Resolve `fsStorage` keys and the environment of git inputs through `host`, like `readKeys` and the Kubb home folder already do. A runtime that overrides `host.cwd()` or `host.env()` now gets the same paths and variables everywhere.
