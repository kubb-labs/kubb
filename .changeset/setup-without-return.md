---
'@kubb/core': minor
'@kubb/kit': minor
'@kubb/adapter-oas': patch
'@kubb/parser-ts': patch
---

Return one object from `setup` with `kubb/kit`: `{ options }`, and for a plugin also its resolver, macros, printer and templates.

- Warn once per plugin that still uses `addTemplate`, `setResolver` or another setup function. They work until v6.
- Keep the user's options when `setup` returns nothing.
- `Resolver.merge(own, options.resolver)` skips an unset resolver. An array in a plugin's `resolver` option warns until v6.

```diff
- setResolver(resolver)
- addTemplate(template)
- return { prefix }
+ return { options: { prefix }, resolver, templates: [template] }
```
