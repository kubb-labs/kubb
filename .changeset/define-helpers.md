---
'@kubb/core': minor
'@kubb/kit': minor
'@kubb/ast': patch
---

Add `defineStorage`, `defineRenderer` and `definePrinter`, named like `defineExtension`: `define` describes something Kubb uses later, and `create` returns a finished object. They replace `createStorage`, `createRenderer` and `createPrinter`, which still work, are deprecated, and are removed in v6.
