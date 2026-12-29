---
'@kubb/core': major
'@kubb/kit': major
'@kubb/studio': patch
---

Replace the `storage` option with `output.write`. Kubb writes the generated files to disk itself.

- Remove `storage` from the config, and `defineStorage`, `fsStorage`, `memoryStorage` and the `Storage` type from `@kubb/core` and `kubb/kit`.
- Add `output.write`, `true` by default. With `false`, Kubb writes nothing to the project and each file in the result holds its printed source as `text`.
- Replace `storage` with `files` in the `kubb:generation:end` payload, and remove it from the result of `build()` and `safeBuild()`.
- Move `cacheStorage` and `resolveCacheDir` from `@kubb/core` into `@kubb/studio`.
- A Studio run without `allowWrite` keeps its output in memory. It no longer writes a copy to a temporary folder.
- To upgrade, remove `storage: fsStorage()`, and replace `memoryStorage()` with `output.write: false`. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#storage).

```diff [plugin.test.ts]
- const { files, storage } = await createKubb({ ...config, storage: memoryStorage() }).build()
- const source = await storage.readItem(files[0]!.path)
+ const { files } = await createKubb({ ...config, output: { path: './gen', write: false } }).build()
+ const source = files[0]?.text
```
