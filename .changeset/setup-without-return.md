---
'@kubb/core': minor
'@kubb/kit': minor
'@kubb/adapter-oas': patch
'@kubb/parser-ts': patch
---

Set the resolved options in the `setup` of a plugin, an adapter or a parser with `setOptions`.

- Without a call, the extension keeps the user's options.
- Deprecate returning the options from `setup`, which works until v6.

```diff
- return { prefix: options.prefix ?? '' }
+ setOptions<PluginExample>({ prefix: options.prefix ?? '' })
```
