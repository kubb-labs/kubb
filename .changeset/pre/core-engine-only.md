---
'@kubb/ast': major
'@kubb/core': major
---

Remove the exports of `@kubb/core` that only Kubb itself used, and the subpaths of `@kubb/ast`.

- Remove `printSummary`, `logLevel`, `formatFileRow`, `kubbStorage`, `resolveKubbDir`, `findDeclarations`, and `createFileInliner`.
- Add `Diagnostics.register()` for the codes of your own package.
- To upgrade, read `files`, `diagnostics`, and `success` from the result of `generate()`, and replace `@kubb/ast/http` with `ast.http`. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#run-a-build-from-code).
