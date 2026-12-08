---
'@kubb/cli': minor
'@kubb/core': minor
---

Remove `--diff` from `kubb generate`, so `--check` only lists the out-of-date files with their line counts.

- Drop `patch` from the `check.files` a custom reporter receives.
- To see the changed lines, run `kubb generate` and then `git diff`.

```diff
- npx kubb generate --check --diff
+ npx kubb generate --check
```
