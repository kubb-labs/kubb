---
'@kubb/core': minor
---

Remove `createAdapter`, the `build` function of an adapter, and `adapter.sources`. Define an adapter with `match` and `parse` through `defineExtension` from `kubb/kit`. The `parse` of an `Adapter` object must return `{ node, document }`, with `sources` optional, and no longer a bare `InputNode`. `adapter.document` still works.

Rename the type `AdapterFactoryOptions` to `AdapterType`. The old name is deprecated.
