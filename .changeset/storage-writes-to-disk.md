---
'@kubb/core': minor
'@kubb/cli': patch
'@kubb/studio': patch
---

Add `writesToDisk` to `Storage`. Set it to `true` on a custom storage that writes files to disk, so Kubb runs the output passes and keeps `kubb-lock.json`.
