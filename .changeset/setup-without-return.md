---
'@kubb/core': minor
'@kubb/kit': minor
'@kubb/adapter-oas': patch
'@kubb/parser-ts': patch
---

`setup` of a plugin, an adapter, and a parser returns nothing. Set the resolved options with `setOptions`, which merges them onto the user's options. Without a call, the extension keeps the user's options.

```ts
export const pluginExample = defineExtension<PluginExample>({
  kind: 'plugin',
  meta: { name: 'plugin-example' },
  setup(options) {
    addTemplate(template)
    setOptions<PluginExample>({ prefix: options.prefix ?? '' })
  },
})
```

`setOptions` is on `this`, on the `kubb` argument, and a composable from `kubb/kit`, for every kind of extension. The `setup` of an adapter and a parser now gets that context too, with `options` and `setOptions`, typed as `ExtensionSetupContext`.

A plugin that returns its options from `setup` still works until v6, but no longer type-checks. Change `return resolved` to `setOptions(resolved)`, and remove a `return options`.
