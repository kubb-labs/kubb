---
'@kubb/core': patch
'@kubb/kit': patch
'@kubb/ast': patch
'@kubb/cli': patch
'@kubb/plugin-barrel': patch
'@kubb/studio': patch
'unplugin-kubb': patch
---

Read plugin context from the `ctx` argument everywhere, and deprecate the composables and `this` that read it implicitly.

- Adds `ctx.getResolver(name)` in setup, `ctx.file` and `ctx.from` in the printer factory, and `memo.compute(key, fn)`.
- Adds `createDriver`, `createHookable`, and `createMemo`. Code that fires `kubb:plugins:end` itself now passes `memo`.
- Deprecates `useConfig`, `useOptions`, `addTemplate`, `setResolver`, `from`, and the other free composables, plus `this` in `setup`, hooks, templates, and macros. They keep working until Kubb v6.

```diff
- setup(options) { addTemplate(typeTemplate); return { ...options, root: useConfig().root } }
+ setup(options, ctx) { ctx.addTemplate(typeTemplate); return { ...options, root: ctx.config.root } }
```
