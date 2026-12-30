---
'@kubb/kit': patch
---

Correct the JSDoc that editors show for `@kubb/kit`, `@kubb/core` and `defineConfig`.

- `ctx.from(...).resolver.name()` shows the real shape of `import`: `{ names: [{ name }], path }`.
