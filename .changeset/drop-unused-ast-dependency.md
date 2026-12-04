---
'@kubb/adapter-oas': patch
'@kubb/plugin-barrel': patch
---

`@kubb/adapter-oas` and `@kubb/plugin-barrel` no longer list `@kubb/ast` as a dependency, since neither imports it. They still get it through `@kubb/kit`.
