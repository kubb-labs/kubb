---
'@kubb/adapter-oas': patch
'@kubb/core': patch
'@kubb/kit': patch
'@kubb/plugin-barrel': patch
'kubb': patch
---

Correct the JSDoc that editors show for `@kubb/kit`, `@kubb/core` and `defineConfig`.

- `ctx.from(...).resolver.name()` shows the real shape of `import`: `{ names: [{ name }], path }`.
- `code` no longer asks for a `root` on the imports of a file that a template returns.
- `group.name` says that `type: 'path'` passes the full URL path.
