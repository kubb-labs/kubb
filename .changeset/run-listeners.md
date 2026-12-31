---
'@kubb/build': major
'@kubb/core': major
'@kubb/kit': major
'@kubb/studio': major
'unplugin-kubb': major
---

Listen to a generation with `kubb.on` or `run.on`. They replace `Hookable` and the `hooks` option.

- Add `run.on(type, listener)` for `kubb:plugins:start`, `kubb:plugins:done`, and `kubb:file:processed`. The generation waits for each listener.
- Add `kubb.on(type, listener)`, which listens to the run of a `createKubb` instance. That run is `options.run`, or one the instance makes.
- Remove `Hookable`, `KubbHooks`, `Kubb.KubbHooksRegistry`, `kubb.hooks`, and the `hooks` option of `createKubb`, `Kubb.generate`, `createBuild`, `connectRunner`, `serveRunner`, and `generateModule` of `unplugin-kubb`.
- Remove the types `KubbPluginsStartContext`, `KubbPluginsDoneContext`, and `KubbFileProcessedContext`. Use `RunListenerPayloads`, such as `RunListenerPayloads['kubb:plugins:done']`.
- Add `onRun` to `connectRunner` and `serveRunner`, called with each run before it starts.

```diff [generate.ts]
- const hooks = new Hookable<KubbHooks>()
- hooks.hook('kubb:plugins:done', onDone)
- Kubb.generate(configs, { hooks, run })
+ run.on('kubb:plugins:done', onDone)
+ Kubb.generate(configs, { run })
```
