---
'@kubb/core': minor
'@kubb/kit': minor
'@kubb/cli': patch
'@kubb/mcp': patch
'unplugin-kubb': patch
---

Fail with `KUBB_INVALID_CONFIG` on a missing config, missing `output.path`, or unknown `output.format` or `output.lint` tool. `kubb generate --check` and `assertValidConfig(config)` from `kubb/kit` run the same check.
