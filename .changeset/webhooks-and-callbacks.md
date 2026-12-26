---
'@kubb/ast': minor
'@kubb/adapter-oas': minor
'@kubb/core': minor
'@kubb/kit': minor
---

OpenAPI webhooks and callbacks reach plugins as operations with `direction: 'receive'`:

- `@kubb/adapter-oas` reads each `webhooks.<name>.<method>` and each `callbacks.<name>.<expression>.<method>` into `operations` on the input node, after the operations a consumer calls, also through a `$ref` to `components.pathItems` or `components.callbacks`. A callback keeps its URL expression as written in `address`, and the `operationId` of the operation that defines it in `callback`. A webhook-only document parses.
- `@kubb/ast` adds `direction`, `name`, `address`, and `callback` to `OperationNode`, the `ReceivedOperationNode` and `CallbackNode` types, and the `ast.http.isReceived` and `ast.http.isCallback` guards. A received operation has no `path`, and `method` is set only with `protocol: 'http'`, so an adapter for a message-based spec can fill the same node.
- `@kubb/ast` also adds three optional fields for sources other than OpenAPI: `protocol` names on an operation that is not HTTP (`'kafka'`, `'mqtt'`, `'amqp'`, `'nats'`, `'ws'`, `'grpc'`, `'graphql'`, `'jsonrpc'`) and `protocol` on a server, `bindings` on an operation for protocol-specific settings, and `keys` on an object schema for the primary key, unique constraints, and indexes of a database record. The OpenAPI adapter sets none of them.
- `@kubb/kit` adds `direction` to an `Operation` template. Set `direction: ['send', 'receive']` to also render webhooks and callbacks. `include`, `exclude`, and `override` rules apply to them as they do to any operation.

An `Operation` template gets sent operations only by default, and the `Operations` template never lists received ones, so plugins built on templates or `addGenerator` generate the same files as before. What changes for a spec with webhooks or callbacks:

- `ctx.operations`, the `kubb:plugin:visit:operation` hook, the `kubb:generate:operation` hook, and a visitor's or macro's `operation` callback now also get received operations. Skip them with `ast.http.isReceived(node)`.
- `ast.http.isOperation` now needs a `path`, so it is false for a received operation.
- With `enums: 'root'` on the adapter, an enum declared inline in a webhook or callback becomes a schema, which schema templates render.
