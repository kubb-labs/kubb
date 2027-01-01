---
'@kubb/core': minor
'kubb': patch
'unplugin-kubb': major
---

Set the config defaults in one place, and load every `kubb.config.ts` with the same loader.

- `createKubb` from `@kubb/core` now sets `output.barrel` to `false` too, so it fills in every default except the adapter.
- `defineConfig` only adds `adapterOas()`. A config it returns no longer holds `barrel`, `format`, and `lint` set to `false`. What Kubb generates stays the same.
- `unplugin-kubb` no longer exports `applyDefaults`. Use `defineConfig` from `kubb/config`.
- The Docker runner loads its config with the loader of the CLI. A config that exports a function now receives an object, so reading `({ input }) => ...` no longer throws.
