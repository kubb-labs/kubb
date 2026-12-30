---
'@kubb/build': major
'@kubb/core': major
'@kubb/kit': major
'kubb': major
'unplugin-kubb': major
---

Replace every hook that only reported progress with an event of the run.

- Rename `kubb:build:start` to `kubb:plugins:start` and `kubb:plugins:end` to `kubb:plugins:done`, and keep `kubb:file:processed`. Every other `kubb:*` hook is removed, with its context type.
- Pass only `config` and `adapter` to `kubb:plugins:start`. The payload no longer has `meta`, `nodeCounts`, `files`, `getPlugin` and `upsertFile`.
- Remove `addHooks`, `listenerCount`, `removeHook` and `removeAllHooks` from `Hookable`. `hook()` returns the function that removes its listener.
- Pass the run to `Diagnostics.emit()`, `runCommand()` and `runOutputPasses()` in place of the hooks.
- To upgrade, read the event that replaces your hook. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#hooks).

```diff [generate.ts]
- kubb.hooks.hook('kubb:plugins:end', onDone)
+ kubb.hooks.hook('kubb:plugins:done', onDone)
```
