---
'@kubb/core': minor
'@kubb/kit': minor
'@kubb/adapter-oas': minor
'@kubb/parser-ts': minor
---

Define a parser with its members directly on the definition, like a plugin.

- Remove `build` and `defineParser`. Move what `build` returned to the definition.
- Fail with `KUBB_INVALID_PLUGIN_OPTIONS` when a config lists an adapter or parser without calling it.
- Deprecate `AdapterOasResolvedOptions`. Use `AdapterOas['resolvedOptions']`.

```diff
- extNames: ['.txt'],
+ match: (file) => file.extname === '.txt',
```
