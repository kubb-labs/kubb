---
'@kubb/cli': minor
'kubb': minor
---

`kubb generate` no longer counts the lines a run adds and deletes. The summary still counts the added, modified, and deleted files, and plain output still lists them. `--check` and `--dry-run` keep the line counts.

`--check` with `output.clean` also reports a leftover hidden file, such as `src/gen/.kubb/fetch.ts`, because a run deletes it.
