---
'@kubb/build': major
'@kubb/core': major
'@kubb/kit': major
'kubb': major
'unplugin-kubb': major
---

Replace every hook that only reported progress with an event of the run.

- Keep `kubb:plugins:end` and `kubb:file:processed`, and rename `kubb:build:start` to `kubb:plugins:start`. Every other `kubb:*` hook is removed, with its context type.
- Remove `addHooks`, `listenerCount`, `removeHook` and `removeAllHooks` from `Hookable`. `hook()` returns the function that removes its listener.
- Pass the run to `Diagnostics.emit()`, `runCommand()` and `runOutputPasses()` in place of the hooks.
- To upgrade, read the event that replaces your hook. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#hooks).

```diff [generate.ts]
- kubb.hooks.hook('kubb:build:start', onStart)
+ kubb.hooks.hook('kubb:plugins:start', onStart)
```
