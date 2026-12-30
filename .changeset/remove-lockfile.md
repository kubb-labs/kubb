---
'@kubb/core': major
'@kubb/cli': major
'kubb': major
---

Remove `kubb-lock.json`. `kubb generate` generates, formats, and lints on every run.

- Remove the `--check`, `--force`, and `--no-lockfile` flags, `Kubb.isUpToDate()`, and `createLockfile()`.
- Build in memory with `--dry-run`, and leave the line counts out of the run summary.
- To upgrade, delete `kubb-lock.json` and replace `--check` in CI. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#lockfile).

```diff [.github/workflows/kubb-check.yml]
- - run: npx kubb generate --check
+ - run: npx kubb generate
+ - run: git add src/gen && git diff --cached --exit-code --stat
```
