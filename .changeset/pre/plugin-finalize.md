---
'@kubb/core': major
'@kubb/kit': major
'kubb': major
---

Return everything a plugin does from `setup`, with a new `finalize` part.

- Add `finalize(files, ctx)`, which runs once after every plugin's templates and returns files to add, such as an index.
- Remove `hooks`, `enforce`, `ctx.setOptions`, `ctx.injectFile`, and `isAggregation` in a `banner` or `footer` function.
- To upgrade, move a `kubb:plugins:end` listener to `finalize`, and replace `enforce` with `dependencies`. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#plugin-authors).

```diff [plugin-example.ts]
- setup(options, ctx) { ctx.setOptions(options); ctx.injectFile(file) }
+ setup: (options) => ({ options, files: [file] })
```
