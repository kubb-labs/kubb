---
'kubb': patch
'unplugin-kubb': patch
---

`defineConfig` from `kubb` no longer loads `unplugin-kubb` and `unplugin`, so loading a `kubb.config.ts` no longer pulls in the bundler integration. `applyDefaults` is still exported from `unplugin-kubb`.
