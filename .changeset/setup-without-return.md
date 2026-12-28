---
'@kubb/core': minor
'@kubb/kit': minor
'@kubb/adapter-oas': patch
'@kubb/parser-ts': patch
---

Return one object from the `setup` of a plugin, with its options, resolver, macros, printer and templates.

- Warn once per plugin that still uses `addTemplate`, `setResolver` or another setup function. They work until v6.
- Set the options of an adapter or a parser with `setOptions` in `setup`.

```diff
- setResolver(resolver)
- addTemplate(template)
- return { prefix }
+ return { options: { prefix }, resolver, templates: [template] }
```
