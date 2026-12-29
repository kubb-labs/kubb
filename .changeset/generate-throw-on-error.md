---
'@kubb/core': major
'kubb': major
---

Make `generate()` the one way to run a build from code, and let it throw when the run fails.

- Add `throwOnError` to `createKubb(config).generate()`, `true` by default. A failed run throws an `AggregateError`, and each entry of its `errors` is a `Diagnostics.Error` with the `diagnostic` that failed. With `false`, the result has `success: false` and the `diagnostics`.
- Remove `build()`, `safeBuild()`, `setup()`, `driver` and `dispose()` from the `Kubb` instance, and the `BuildOutput` type.
- Remove the `Driver` class from the exports of `@kubb/core`.
- Add `sources` to `GenerateResult`, and export `GenerateResult` and `GenerateOptions` from `kubb`.
- `Kubb.generate(configs)` is unchanged. It yields one result per config and does not throw for a failed config.
- To upgrade, replace `build()` with `generate()`, and `safeBuild()` with `generate({ throwOnError: false })`. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#run-a-build-from-code).

```diff [generate.ts]
- const { files, diagnostics } = await createKubb(config).safeBuild()
- if (Diagnostics.hasError(diagnostics)) process.exitCode = 1
+ const { success, files } = await createKubb(config).generate({ throwOnError: false })
+ if (!success) process.exitCode = 1
```
