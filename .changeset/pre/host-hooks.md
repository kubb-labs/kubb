---
'@kubb/build': major
'@kubb/core': major
'@kubb/kit': major
'kubb': major
'unplugin-kubb': major
---

Follow a build with events, which are plain JSON, and stop it with `cancel()`. They replace most hooks.

- Add `events` and `cancel()` to `Kubb.generate(configs)`, and `createRun()` for a run of your own.
- Remove every `kubb:*` hook except `kubb:file:processed`, `kubb:plugins:start`, and `kubb:plugins:done`.
- To upgrade, read the event that replaces your hook. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#hooks).

```diff [generate.ts]
- kubb.hooks.hook('kubb:build:start', onStart)
- kubb.hooks.hook('kubb:plugins:end', onDone)
+ kubb.hooks.hook('kubb:plugins:start', onStart)
+ kubb.hooks.hook('kubb:plugins:done', onDone)
```
