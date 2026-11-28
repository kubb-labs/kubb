---
'@kubb/core': patch
'@kubb/cli': patch
---

Report `KUBB_INVALID_CONFIG` for a config without `output.path` in `kubb generate` too. `generate()` now checks the config before `kubb:generation:start`, and `Kubb.isUpToDate` treats an invalid config as out of date, so the CLI no longer crashes with a raw `TypeError`.
