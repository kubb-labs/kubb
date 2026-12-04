---
'@kubb/cli': minor
'unplugin-kubb': patch
---

Add `kubb init --force`, so `--yes` no longer overwrites an existing `kubb.config.ts`.

- Every command prints a failure once, with its diagnostic code and help.
- `kubb validate` and `unplugin-kubb` warn when a config exists but fails to load.
- `kubb generate` rebuilds when the config imports a local module.
