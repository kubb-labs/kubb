---
'@kubb/core': major
'kubb': major
---

Run a build from code with `generate()` only. It throws when the run fails.

- Remove `build()`, `safeBuild()`, `setup()`, `driver`, and `dispose()` from the `Kubb` instance.
- To upgrade, replace `build()` with `generate()`, and `safeBuild()` with `generate({ throwOnError: false })`. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#run-a-build-from-code).

```diff [generate.ts]
- const { files } = await createKubb(config).build()
+ const { files } = await createKubb(config).generate()
```
