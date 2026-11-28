---
'@kubb/core': minor
'@kubb/cli': patch
'@kubb/studio': patch
---

Add `writesToDisk` to `Storage`. Set it to `true` on a custom storage that writes each file to disk, so Kubb runs `output.format`, `output.lint`, and `output.postGenerate` and keeps `kubb-lock.json`.

- `fsStorage` sets it. A storage named `'fs'` without the flag still counts until v6. `name` only names the backend in logs and diagnostics.
- Export `writesToDisk(storage)` from `@kubb/core` to read the flag with that fallback.
- The Studio staging storage is now named `staging`.
