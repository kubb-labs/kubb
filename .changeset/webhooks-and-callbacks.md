---
'@kubb/ast': minor
'@kubb/adapter-oas': minor
'@kubb/core': minor
'@kubb/kit': minor
---

OpenAPI webhooks and callbacks reach plugins as `WebhookNode`s:

- `@kubb/adapter-oas` reads each `webhooks.<name>.<method>` and each `callbacks.<name>.<expression>.<method>` into `webhooks` on the input node, also through a `$ref` to `components.pathItems` or `components.callbacks`. A callback keeps its URL expression as written in `address`, and the `operationId` of the operation that defines it in `callback`. A webhook-only document parses.
- `@kubb/ast` adds the `Webhook` node kind with `ast.factory.createWebhook`, the `ast.http.isCallback` and `ast.http.isWebhook` guards, and a `webhook` callback for visitors and macros.
  `method` is set only with `protocol: 'http'`, so an adapter for a message-based spec can fill the same node.
- `@kubb/core` adds the `kubb:plugin:visit:webhook` hook and `ctx.webhooks`.
- `@kubb/kit` adds the `Webhook` template kind and the `kubb:generate:webhook` hook. `include`, `exclude`, and `override` rules apply to webhooks as they do to operations.

Webhooks and callbacks stay out of `operations`, so existing plugins generate the same files as before. One exception: with `enums: 'root'` on the adapter, an enum declared inline in a webhook or callback becomes a schema, which schema templates render.
