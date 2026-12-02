---
'@kubb/kit': minor
'@kubb/core': minor
---

Add variants: named alternatives of the output a template writes for one operation or schema.

- `defineTemplate` takes `variants`. Kit runs `render` once as `'default'`, then once per variant whose function returns `true`, and sets `ctx.variant`.
- `include`, `exclude`, and `override` take `{ type: 'variant', pattern }` entries, which keep, skip, or reconfigure one variant.
- A plugin that adds a `variants?: Array<Variants<ResolvedOptions>>` option lets users add their own variants for the nodes a filter matches.
- `response.status` and `response.body` of `resolverOperationResponse` take `{ variant }`, so a plugin asks another plugin for the name of one variant. Through `from`, a name member called with `{ variant }` gets the import of that variant's file.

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
