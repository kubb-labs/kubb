---
'@kubb/core': minor
'@kubb/kit': minor
'@kubb/adapter-oas': patch
'@kubb/parser-ts': patch
---

Return one object from `setup`: `{ options }`, and for a plugin also its resolver, macros, printer and templates.

- Warn once per plugin that still uses `addTemplate`, `setResolver` or another setup function. They work until v6.
- Keep the user's options when `setup` returns nothing.

```diff
- setResolver(resolver)
- addTemplate(template)
- return { prefix }
+ return { options: { prefix }, resolver, templates: [template] }
```
