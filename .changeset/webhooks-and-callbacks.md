---
'@kubb/ast': minor
'@kubb/adapter-oas': minor
'@kubb/core': minor
'@kubb/kit': minor
---

Read OpenAPI webhooks and callbacks into the AST as operations with `direction: 'receive'`.

- `@kubb/adapter-oas` adds them to `operations`, after the operations a consumer calls.
- `@kubb/ast` adds `direction`, `name`, `address`, `bindings`, and `callback` to `OperationNode`, the `ast.operation.isReceived` and `ast.operation.isCallback` guards, `protocol` names for transports other than HTTP, such as `'kafka'`, and `keys` on an object schema.
- `@kubb/kit` adds `direction` to an `Operation` template. Set `direction: ['send', 'receive']` to also render webhooks and callbacks.

Templates get sent operations only by default, so existing plugins generate the same files. Code that reads `ctx.operations` or the operation hooks now also gets received operations, and `ast.http.isOperation` is false for them.
