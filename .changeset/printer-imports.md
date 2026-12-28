---
'@kubb/kit': minor
'@kubb/renderer-jsx': patch
---

Import a schema in the printer handler that prints its name. `resolver.imports` works until v6.

- Keep the import from `ctx.from()` for a schema that the plugin's own `include` or `exclude` leaves out.
- In JSX, write an import that a printer handler takes from `ctx.from()` as a relative path.

```diff
- const imports = ctx.resolver.imports({ node, root: ctx.root, output })
+ const { name, import: schemaImport } = this.options.from().resolver.name(schemaName)
+ if (schemaImport) this.import(schemaImport)
```
