---
'@kubb/core': minor
---

Remove `createAdapter`, the `build` function of an adapter, and `adapter.sources`.

- Define an adapter with `match` and `parse` through `defineExtension`.
- Return `{ node, document }` from the `parse` of an `Adapter` object, not a bare `InputNode`.
- Deprecate the type `AdapterFactoryOptions`. Use `AdapterType`.
