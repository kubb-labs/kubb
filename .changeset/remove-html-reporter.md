---
'@kubb/core': patch
'@kubb/cli': patch
'kubb': patch
---

Remove the `html` reporter. `--reporter` now takes `cli`, `json`, and `file`.

- Remove `needsPluginFiles` from `createReporter` and `pluginFiles` from `GenerationResult`, which only the `html` reporter used.
