---
'@kubb/ast': minor
'@kubb/adapter-oas': minor
'@kubb/core': minor
'@kubb/kit': minor
---

Read OpenAPI webhooks and callbacks into the AST as operations with `direction: 'receive'`.

- `@kubb/adapter-oas` adds them to `operations`, after the sent operations.
- `@kubb/ast` adds `direction`, `name`, `address`, `bindings`, and `callback` to `OperationNode`, the `ast.operation.isReceived` and `ast.operation.isCallback` guards, non-HTTP `protocol` names such as `'kafka'`, and `keys` on an object schema.
- `@kubb/kit` adds `direction` to an `Operation` template. The default is `['send']`, so existing plugins generate the same files.

Code that reads `ctx.operations` or the operation hooks now also gets received operations, and `ast.http.isOperation` is false for them.
