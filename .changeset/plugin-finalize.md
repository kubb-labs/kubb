---
'@kubb/core': major
'@kubb/kit': major
'@kubb/plugin-barrel': patch
'kubb': major
---

Give plugins one `finalize` part, and remove `hooks` and `enforce` from the plugin definition.

- Add `finalize(files, ctx)` to what `setup` returns. It runs once after every plugin's templates and returns the files to add, such as an index.
- Add `ctx.plugins`, every plugin of the build with its resolved options.
- Remove `hooks` and `enforce` from a plugin, `ctx.hooks`, and the `kubb:generate:*` hooks. A plugin with a listener in `hooks` fails with `KUBB_INVALID_PLUGIN_OPTIONS`.
- Remove `upsertFile` and `getPlugin` from the hook payloads. A listener added with `kubb.hooks.hook()` reads the build and no longer adds to it.
- Add the `kubb:plugins:progress` hook. Every `kubb:plugin:end` now fires after the walk, and its `duration` covers `finalize`.
- To upgrade, move a `kubb:plugins:end` listener to `finalize`, and replace `enforce` with `dependencies`. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#plugin-authors).
