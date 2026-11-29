---
'@kubb/core': patch
'@kubb/kit': patch
---

Core deprecations and fixes:

- Deprecate `BuildOutput.driver`. Read `files`, `input`, and `storage` from the result instead.
- Deprecate `assertPluginOption` in `@kubb/core`. Import it from `kubb/kit`. Kubb v6 removes it from `@kubb/core`.
- `memoryStorage` now returns `readKeys(base)` paths relative to `base`, like `fsStorage`.
- `memoryStorage` `empty(base)` no longer clears sibling folders such as `gen2/`.
- Fail with `KUBB_INVALID_PLUGIN_OPTIONS` on an invalid `include`, `exclude`, or `override` filter.
