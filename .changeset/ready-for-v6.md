---
'@kubb/core': patch
'@kubb/kit': patch
'@kubb/cli': patch
---

Add the Kubb v6 way next to three v5 APIs, so a config, a script, or a plugin can switch before the upgrade:

- `output.write: false` generates without writing to the project and returns each file with its printed `text`. It replaces `storage: memoryStorage()`.
- `generate({ throwOnError: true })` throws an `AggregateError` for a failed run. It replaces `build()`, and `generate()` replaces `safeBuild()`.
- `finalize` in what `setup` returns with `kubb/kit` adds files after every plugin ran, and `ctx.plugins` lists the plugins of the build. It replaces a `kubb:plugins:end` listener.

`storage` and the storage factories, `build()`, `safeBuild()`, `setup()`, and `hooks` and `enforce` on a plugin are deprecated. They work until Kubb v6. See [Deprecations](https://kubb.dev/docs/5.x/reference/deprecations#ready-for-v6).
