---
'@kubb/core': patch
---

`memoryStorage` now matches `fsStorage`: `readKeys(base)` returns paths relative to `base`, and `empty(base)` leaves sibling folders such as `gen2/` alone.
