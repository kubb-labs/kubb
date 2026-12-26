---
'@kubb/ast': minor
'@kubb/adapter-oas': minor
'@kubb/core': minor
'@kubb/kit': minor
---

OpenAPI webhooks and callbacks reach plugins as operations with `direction: 'receive'`:

- `@kubb/adapter-oas` reads each `webhooks.<name>.<method>` and each `callbacks.<name>.<expression>.<method>` into `webhooks` on the input node, also through a `$ref` to `components.pathItems` or `components.callbacks`. A callback keeps its URL expression as written in `address`, and the `operationId` of the operation that defines it in `callback`. A webhook-only document parses.
- `@kubb/ast` adds `direction`, `name`, `address`, and `callback` to `OperationNode`, the `ReceivedOperationNode` and `CallbackNode` types, and the `ast.http.isReceived` and `ast.http.isCallback` guards. A received operation has no `path`, and `method` is set only with `protocol: 'http'`, so an adapter for a message-based spec can fill the same node.
- `@kubb/ast` also adds three optional fields for sources other than OpenAPI: `protocol` names on an operation that is not HTTP (`'kafka'`, `'mqtt'`, `'amqp'`, `'nats'`, `'ws'`, `'grpc'`, `'graphql'`, `'jsonrpc'`) and `protocol` on a server, `bindings` on an operation for protocol-specific settings, and `keys` on an object schema for the primary key, unique constraints, and indexes of a database record. The OpenAPI adapter sets none of them.
- `@kubb/core` adds the `kubb:plugin:visit:webhook` hook and `ctx.webhooks`.
- `@kubb/kit` adds `direction` to an `Operation` template. Set `direction: ['send', 'receive']` to also render webhooks and callbacks. `include`, `exclude`, and `override` rules apply to them as they do to any operation.

Received operations stay out of `operations`, and an `Operation` template gets sent operations only by default, so existing plugins generate the same files as before. Two things to know:

- `ast.http.isOperation` now needs a `path`, and a visitor's `operation` callback also runs for the operations in `webhooks` when it walks a whole input node.
- With `enums: 'root'` on the adapter, an enum declared inline in a webhook or callback becomes a schema, which schema templates render.
