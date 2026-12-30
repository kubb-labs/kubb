---
'@kubb/core': major
'@kubb/studio': minor
---

Remove the exports of `@kubb/core` that only the CLI, Kubb Studio, and `unplugin-kubb` used.

- Remove `printSummary`, `logLevel`, `formatFileRow`, `kubbStorage`, `resolveKubbDir`, and `findDeclarations`.
- Remove the types `PrintSummaryOptions`, `SummaryRenderer`, `Report`, `GenerationResult`, `FileChange`, `FileChanges`, `FileStatus`, and `Versions`.
- Export `formatFileRow` from `@kubb/studio/protocol`.
- Remove the `position` option of `Diagnostics.serialize`, which nothing passed.
- To upgrade, read `files`, `diagnostics`, and `success` from the result of `generate()` instead of printing a summary. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#run-a-build-from-code).
