---
'kubb': patch
'unplugin-kubb': patch
---

`defineConfig` from `kubb` no longer loads `unplugin-kubb` and `unplugin`. The config defaults now live in a module both packages share, so a `kubb.config.ts` loads only the adapter, parsers and barrel plugin it needs. `applyDefaults` is still exported from `unplugin-kubb`.
