---
'@kubb/core': major
'kubb': major
---

Make `generate()` the one way to run a build from code, and let it throw when the run fails.

- Add `throwOnError` to `generate()`, `true` by default. A failed run throws an `AggregateError` of `Diagnostics.Error` entries. With `false`, the result has `success: false`.
- Remove `build()`, `safeBuild()`, `setup()`, `driver` and `dispose()` from the `Kubb` instance, the `Driver` export of `@kubb/core`, and the `BuildOutput` type.
- Add `sources` to `GenerateResult`, and export `GenerateResult` and `GenerateOptions` from `kubb`.
- To upgrade, replace `build()` with `generate()`, and `safeBuild()` with `generate({ throwOnError: false })`. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#run-a-build-from-code).
