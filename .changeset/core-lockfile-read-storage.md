---
'@kubb/core': patch
'@kubb/cli': patch
---

Read `kubb-lock.json` through the config's storage, the same way it is written. A storage that stages its files, such as a Kubb Studio agent's, now reads back the lockfile it staged instead of the one on disk. `kubb generate --dry-run` still compares against the lockfile on disk.
