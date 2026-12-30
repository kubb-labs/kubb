---
'@kubb/core': major
'@kubb/cli': major
'kubb': major
'@kubb/studio': minor
---

Remove `kubb-lock.json`. `kubb generate` generates, formats, and lints on every run.

- Remove `--check`, `--dry-run`, `--force`, and `--no-lockfile` from `kubb generate`. Kubb stops with exit code 2 when you pass one. `kubb add`, `init`, `remove`, and `update` keep `--dry-run`.
- Remove `Kubb.isUpToDate()`, the `force` and `lockfile` options of `generate()`, and `createLockfile`, `Lockfile`, `LockfileOptions`, and `LOCKFILE_NAME` from `@kubb/core`.
- The preview in Kubb Studio compares the output with the files on disk itself. When `output.format`, `output.lint`, or `output.postGenerate` is set, it ignores quotes, commas, semicolons, parentheses, and whitespace, so a formatted file no longer shows as changed.
- To upgrade, delete `kubb-lock.json` and replace `kubb generate --check` in CI. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#lockfile).

```diff [.github/workflows/kubb-check.yml]
- - run: npx kubb generate --check
+ - run: npx kubb generate
+ - run: git add src/gen && git diff --cached --exit-code --stat
```
