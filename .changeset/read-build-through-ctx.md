---
'@kubb/kit': minor
'@kubb/core': patch
'@kubb/plugin-barrel': patch
---

Read the build only through `ctx` in plugin code. `useKubb` and the functions like it work until v6.

- Pass `ctx` to every hook, with `ctx.getResolver(name)`, and `ctx.from(source)` to the printer factory.
- Pass a plugin's own resolver to `resolver` in `provides`.
- Warn once per plugin that still uses `useKubb`, `useConfig`, `getResolver`, `file`, `from` or `renderer`.

```diff
- const resolver = useKubb().getResolver('plugin-ts')
+ const resolver = ctx.getResolver('plugin-ts')
```
