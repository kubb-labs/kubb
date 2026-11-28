---
'@kubb/core': patch
---

Make `memoryStorage` list and empty only the keys inside the folder `base`, as `fsStorage` does.

- `readKeys(base)` now returns posix paths relative to `base`, as the `Storage` type documents. It returned the full keys before.
- `empty('/p/src/gen')` no longer deletes the keys under `/p/src/gen2/` or `/p/src/generated/`.
