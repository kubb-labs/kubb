---
'@kubb/core': minor
'@kubb/cli': patch
'@kubb/studio': patch
---

Add `writesToDisk` to `Storage`. Set it to `true` on a custom storage that writes each file to disk, so Kubb runs `output.format`, `output.lint`, and `output.postGenerate` and keeps `kubb-lock.json`.

- `fsStorage` sets it. A storage named `'fs'` without the flag still counts until v6, so `name` can go back to naming the backend.
- The Studio staging storage is now named `staging`.
