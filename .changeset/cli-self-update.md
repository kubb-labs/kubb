---
'@kubb/cli': minor
'@kubb/core': patch
---

Add `kubb self-update`, which updates the Kubb CLI with the package manager that installed it.

```shell
kubb self-update
kubb self-update --dry-run
```

- A global install runs `npm i -g`, `pnpm add -g`, `yarn global add`, or `bun add -g`. A project dependency is updated with the project's package manager.
- Every command, `kubb --version`, and `kubb --help` now print `Update available: v5.14.2 → v5.34.0. Run kubb self-update to update.` to stderr when npm has a newer version. Before, only `kubb generate` did. The check runs at most once a day and stays off in CI, for AI coding agents, and with `--json`.
