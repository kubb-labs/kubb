---
'@kubb/kit': minor
'@kubb/core': minor
---

Add variants: named alternatives of the output a template writes for one operation or schema.

- `defineTemplate` takes `variants`. Kit runs `render` once as `'default'`, then once per variant whose function returns `true`, and sets `ctx.variant`.
- `include`, `exclude`, and `override` take `{ type: 'variant', pattern }` entries, which keep, skip, or reconfigure one variant.
- `PluginOptions` takes `variants`, so users add their own variants for the nodes a filter matches.
- Kubb warns when a variant writes the same files and names as `default`, since that output is dropped.
- Through `from`, a resolver member called with `{ variant }` as its last argument gets the import of that variant's file.
- `TemplateContext` has a required `variant`: the name of the output the current `render` call writes.
- `resolver.default.options(node, { …, variant, variants })` returns the options of one variant, or `null` when the rules leave it out.
- `FileManager.dispatch` and `ctx.dispatch` resolve to the files they stored.

```ts
export const queryOperation = defineTemplate<PluginQuery>({
  kind: 'Operation',
  variants: {
    suspense: ({ options }) => !!options.suspense,
  },
  render(node, ctx) {
    // ctx.variant is 'default' or 'suspense'
  },
})
```
