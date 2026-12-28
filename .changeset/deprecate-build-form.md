---
'@kubb/core': minor
'@kubb/kit': minor
---

Deprecate `build` in an adapter or a parser. It works until v6, and each build warns once per extension.

- Replace `createAdapter` and `defineParser` with `defineExtension`.
- Read `document` and `sources` from the result of `adapter.parse()`.
- Deprecate the type `AdapterFactoryOptions`. Use `AdapterType`.
