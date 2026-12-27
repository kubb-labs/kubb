---
'@kubb/kit': minor
---

Write an adapter with only `match` and `parse`. Kubb reads the spec, bundles its `$ref`s, caches the result, and finds the line of a problem. This replaces `build` and `createAdapter`. Adapters are experimental and can change in a minor release.

```ts
export const adapterEvents = defineExtension({
  kind: 'adapter',
  meta: { name: 'events' },
  match: (value) => 'asyncapi' in value,
  parse: ({ document }) => ({
    schemas: document.entries('#/components/messages').map(({ key, pointer }) => ast.factory.createSchema({ type: 'object', name: key, pointer })),
  }),
})
```

Add the macros `macroRootEnums`, which moves inline enums to the top level, and `macroCamelCasePathParams`, which renames path parameters to camelCase.
