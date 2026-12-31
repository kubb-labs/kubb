---
'@kubb/core': major
'@kubb/kit': major
---

A plugin adds files in one way: it returns them. A template returns them from `render`, and a plugin returns them from `finalize`.

- Remove `ctx.addFile()`, `ctx.upsertFile()`, and `ctx.dispatch()` from the plugin, printer, and template contexts. `ctx.getFile()` stays.
- Remove the `processOutput` option of `kubb.generate()` and `Kubb.generate()`. Kubb always runs its own output passes.

```diff [template.ts]
  render(node, ctx) {
-   await ctx.upsertFile(createFile(node))
+   return createFile(node)
  }
```
