---
'@kubb/core': major
'@kubb/studio': minor
---

Remove the exports of `@kubb/core` that only the CLI, Kubb Studio, and `unplugin-kubb` used.

- Remove `printSummary`, `logLevel`, `formatFileRow`, `kubbStorage`, `resolveKubbDir`, and `findDeclarations`.
- Remove the types `PrintSummaryOptions`, `SummaryRenderer`, `Report`, `GenerationResult`, `FileChange`, `FileChanges`, `FileStatus`, and `Versions`.
- Export `formatFileRow` from `@kubb/studio/protocol`, and `studioDiagnostics` from `@kubb/studio`.
- Remove the `position` option of `Diagnostics.serialize`, which nothing passed.
- Move the `studio*` keys of `Diagnostics.code` to `@kubb/studio`, which adds them back when it loads. The `KUBB_STUDIO_*` codes stay the same.
- Add `Diagnostics.register`, which adds the codes of another package to `Diagnostics.code`. `Kubb.DiagnosticRegistry` types them.
- `Diagnostics.explain` returns `undefined` for a code that is not registered.
- To upgrade, read `files`, `diagnostics`, and `success` from the result of `generate()` instead of printing a summary. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#run-a-build-from-code).
