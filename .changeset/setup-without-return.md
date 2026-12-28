---
'@kubb/core': minor
'@kubb/kit': minor
---

`setup` of a plugin, an adapter, and a parser no longer has to return the options. A `setup` that returns nothing keeps the user's options, so one that only registers templates or a resolver can end without `return options`. For a plugin, it also keeps what `setOptions` set.

```ts
export const pluginExample = defineExtension({
  kind: 'plugin',
  meta: { name: 'plugin-example' },
  setup() {
    addTemplate(template)
  },
})
```
