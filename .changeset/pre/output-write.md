---
'@kubb/core': major
'@kubb/kit': major
---

Replace the `storage` option with `output.write`. Kubb writes the generated files to disk itself.

- Set `output.write: false` to write nothing. Each file in the result then holds its source as `text`.
- To upgrade, remove `storage: fsStorage()`, and replace `memoryStorage()` with `output.write: false`. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#storage).

```diff [plugin.test.ts]
- const { files, storage } = await createKubb({ ...config, storage: memoryStorage() }).build()
- const source = await storage.readItem(files[0]!.path)
+ const { files } = await createKubb({ ...config, output: { path: './gen', write: false } }).generate()
+ const source = files[0]?.text
```
