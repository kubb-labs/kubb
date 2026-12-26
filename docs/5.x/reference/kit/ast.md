---
layout: doc
title: AST and node builders
description: The ast namespace in kubb/kit builds and walks Kubb AST nodes. Covers the node tree, schema types, and each helper group with its return value and a sample call.
outline:
  - 2
  - 3
order: 8
navigation:
  title: AST & node builders
  icon: i-iconoir-code-brackets
---

# AST and node builders

`ast` from `kubb/kit` holds the AST API in one namespace, like `ts.factory` for TypeScript: `ast.factory` builds nodes, `ast.node` walks them, and each other group covers one subject. [Architecture](/docs/5.x/introduction/architecture#ast) explains why the AST exists.

## Node tree {#node-tree}

An adapter returns one `InputNode`. Every node has a `kind`. A `ref` schema points at a schema in `schemas` instead of copying it.

```mermaid
flowchart TD
  input[InputNode]:::core --> schemas["schemas: SchemaNode[]"]
  input --> operations["operations: OperationNode[]"]
  input --> meta["meta: InputMeta"]
  operations --> parameters["parameters: ParameterNode[]"]
  operations --> requestBody["requestBody: RequestBodyNode"]
  operations --> responses["responses: ResponseNode[]"]
  requestBody --> content["content: ContentNode[]"]
  responses --> content
  schemas --> properties["properties: PropertyNode[]"]
  parameters --> schema["schema: SchemaNode"]
  properties --> schema
  content --> schema
```

A template returns `FileNode`s, a second tree with `sources`, `imports`, and `exports`. Each `SourceNode` holds code nodes: `Text`, `Const`, `Type`, `Function`, `ArrowFunction`, `Jsx`, and `Break`.

Input, operation, schema, parameter, request body, response, and content nodes keep vendor extensions (`x-*` keys) in `extensions`.

### Sent and received operations {#webhooks}

An `OperationNode` has a `direction`. `'send'` is a call the consumer makes, and it is the default when `direction` is absent. `'receive'` is a request or message the API sends to the consumer, such as an OpenAPI webhook or callback.

Sent and received operations sit in `operations`: the sent ones first, then the received ones. The OpenAPI adapter adds a received operation for each `webhooks.<name>.<method>`, then for each `callbacks.<name>.<expression>.<method>` of an operation.

A received operation has no `path`, so `ast.http.isOperation` is false for it. Code that builds a request from `operations` must skip the received ones:

```ts
const callable = input.operations.filter((operation) => !ast.operation.isReceived(operation))
```

An `Operation` [template](/docs/5.x/reference/kit/templates#definetemplate) does this for you: it gets sent operations only, unless it asks for received ones.

A received operation has the `operationId`, `tags`, `parameters`, `requestBody`, and `responses` of any operation, no `path`, and these fields:

| Field         | Holds                                                                                                                        |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `direction`   | `'receive'`                                                                                                                  |
| `name`        | The key under `webhooks` or `callbacks`, such as `newPet`                                                                    |
| `protocol`    | `'http'` for an HTTP request. Another transport's name, such as `'kafka'`, or absent when the source names none |
| `method`      | Only with `protocol: 'http'`: the HTTP method the API sends, such as `'POST'`                                                |
| `address`     | Where the message goes, as written: a callback's URL expression, such as `{$request.body#/callbackUrl}`. Absent on a webhook |
| `operationId` | The declared `operationId`, else `<method>_<name>` for a webhook and `<operationId>_<name>_<method>` for a callback          |
| `callback`    | Only on a callback: the `operationId` of the operation that defines it                                                       |

The model is not tied to OpenAPI or to HTTP. An adapter for a message-based spec, such as AsyncAPI, maps a `send` action to a sent operation and a `receive` action to a received one. Such an operation has no `method` or `path`.

| Source                                   | Becomes                                                                                        |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Transport                                | `protocol`: `'kafka'`, `'mqtt'`, `'amqp'`, `'nats'`, `'ws'`, `'grpc'`, `'graphql'`, `'jsonrpc'` |
| Channel or topic, such as `user/{id}/up` | `address`, with each `{id}` as a parameter with `in: 'path'`                                   |
| Message payload                          | `requestBody`, one content entry per content type                                              |
| Message headers                          | Parameters with `in: 'header'`                                                                 |
| Reply, where the protocol has one        | `responses`. Otherwise `[]`                                                                    |
| Protocol settings, such as an MQTT QoS   | `bindings`, keyed by protocol: `{ mqtt: { qos: 1 } }`                                          |
| Server transport, such as `kafka-secure` | `protocol` on the server in `meta.servers`                                                     |

`protocol`, `address`, and `bindings` are optional on every operation, sent or received. `node.protocol === 'http'` guarantees `method`. Use `ast.http.isOperation(node)` before reading `path`, since a received HTTP operation has none.

A server-sent event stream is a sent HTTP operation whose response has the `text/event-stream` content type.

The `operation` callback of a visitor or macro runs for sent and received operations alike. Check `node.direction` to treat them differently.

### Keys of a database record {#keys}

An object schema from a database source, such as a SQL table, lists its keys in `keys`. Each key names one or more of the schema's `properties`. A source without keys, such as OpenAPI, leaves `keys` off.

```ts
keys: [
  { kind: 'primary', properties: ['id'] },
  { kind: 'unique', properties: ['tenantId', 'email'], name: 'users_email_key' },
  { kind: 'index', properties: ['createdAt'] },
]
```

### Schema types

A `SchemaNode` narrows by its `type`. `ast.schema.types` lists every value.

| Family     | Types                                                                                         | Notes                                                                              |
| ---------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Structural | `object`, `array`, `tuple`, `union`, `intersection`, `enum`, `not`                            |                                                                                    |
| Scalar     | `string`, `number`, `integer`, `bigint`, `boolean`, `null`, `any`, `unknown`, `void`, `never` | `integer` prints as `number`.                                                      |
| Special    | `ref`, `date`, `datetime`, `time`, `uuid`, `email`, `url`, `ipv4`, `ipv6`, `blob`             | `blob` is binary data, with `contentMediaType` and `contentEncoding` in `content`. |

## `ast.factory` {#factory-functions}

`ast.factory` builds typed nodes with defaults filled in, instead of object literals.

| Tree       | Factories                                                                                                                                                         |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Input      | `createInput`, `createSchema`, `createOperation`, `createOperations`, `createParameter`, `createProperty`, `createResponse`, `createRequestBody`, `createContent` |
| File       | `createFile`, `createSource`, `createImport`, `createExport`                                                                                                      |
| Code nodes | `createText`, `createConst`, `createType`, `createFunction`, `createArrowFunction`, `createJsx`, `createBreak`                                                    |

```typescript [factory.ts]
import { ast } from 'kubb/kit'

ast.factory.createSchema({ type: 'string', format: 'email' })
// { kind: 'Schema', type: 'string', primitive: 'string', format: 'email' }
```

## `ast.node` {#visitors}

`ast.node` walks a tree with a visitor that has a callback per kind: `input`, `operation`, `schema`, `property`, `parameter`, and `response`. In a plugin, use a [macro](#macros) instead of `transform`.

| Helper               | Returns                                     |
| -------------------- | ------------------------------------------- |
| `ast.node.transform` | A new tree with the visitor's replacements  |
| `ast.node.collect`   | The visitor's non-null results, depth-first |
| `ast.node.kinds`     | Every node `kind`, such as `'Schema'`       |
| `ast.node.getText`   | Code node text, joined by newlines          |

| `transform` and `collect` option | Effect                                                                                                          |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `depth: 'shallow'`               | Skips nested schemas.                                                                                           |
| `parent`                         | The parent the subtree root sees, such as the `InputNode` holding a schema. Nested nodes get their real parent. |

```typescript [node.ts]
import { ast } from 'kubb/kit'

const root = ast.factory.createInput({ schemas: [], operations: [] })
const strict = ast.node.transform(root, {
  schema(node) {
    return node.type === 'object' && node.additionalProperties === undefined ? { ...node, additionalProperties: false } : node
  },
})
```

## `ast.macro` {#macros}

A macro is a named transform that rewrites nodes before printing. `defineMacro` returns it typed as a `Macro`, and [Macros](/docs/5.x/how-to/customize#macros) shows how to register one.

| Helper                   | Returns                                                                |
| ------------------------ | ---------------------------------------------------------------------- |
| `ast.macro.apply`        | The tree after running the macros                                      |
| `ast.macro.compareOrder` | Compares two `enforce` values for a sort: `'pre'` first, `'post'` last |

| Built-in macro from `kubb/kit`    | Does                                                      |
| --------------------------------- | --------------------------------------------------------- |
| `macroDedupeUnion`                | Drops repeated union members, ignoring the source pointer |
| `macroDiscriminatorEnum(options)` | Turns a discriminator property into an enum of its values |
| `macroEnumName(options)`          | Names an inline enum from its parent and property         |

### Macro options and callbacks {#macro-options-and-callbacks}

A macro has the callbacks of an [`ast.node`](#visitors) visitor. `match` returning `false` skips a node. Each callback gets the visitor context, with the node's `parent`, as `this` and as its second argument, and returns a replacement node, or `undefined` or `null` to keep the original.

```typescript [Type definition]
type Macro = {
  name: string
  enforce?: 'pre' | 'post'
  match?: (node: Node) => boolean
  schema?(node: SchemaNode, context): SchemaNode | null | undefined
  operation?(node: OperationNode, context): OperationNode | null | undefined
  // input, property, parameter, response
}
```

## `ast.schema` {#ast-schema}

| Helper                          | Returns                                                                                                                                                                                                            |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ast.schema.types`              | Every schema `type`, such as `'string'`                                                                                                                                                                            |
| `ast.schema.narrow`             | The schema typed as a given `type`, or `null`                                                                                                                                                                      |
| `ast.schema.find`               | The first matching schema. `follow: ['ref']` also searches resolved refs. See [Schema search cache](#schema-search-cache).                                                                                         |
| `ast.schema.applyOptionality`   | Marks the schema `optional` if not required, `nullish` if also nullable                                                                                                                                            |
| `ast.schema.findProperties`     | The named properties on an object, resolved ref, or intersection, not a union                                                                                                                                      |
| `ast.schema.getLiterals`        | The literals an enum, resolved ref, or literal union allows                                                                                                                                                        |
| `ast.schema.inferDiscriminator` | The property each member pins to its own literal                                                                                                                                                                   |
| `ast.schema.getEmbeddedJson`    | The schema of JSON inside a string (`contentMediaType` with `contentSchema`)                                                                                                                                       |
| `ast.schema.is`                 | Whether a schema is `binary`, `string`, `text`, `scalar`, `const`, `enumLike`, or `untyped`. `follow: ['ref']` jumps to resolved targets and `['array']` matches when some item does, repeating until a ref cycle. |

```typescript twoslash [schema.ts]
import { ast } from 'kubb/kit'

const root = ast.factory.createInput({ schemas: [], operations: [] })
const dateSchema = ast.schema.find(root, { follow: ['ref'], predicate: (schema) => schema.type === 'date' })
```

## `ast.ref` {#ast-ref}

| Helper                | Returns                                                                  |
| --------------------- | ------------------------------------------------------------------------ |
| `ast.ref.getName`     | The target name, `targetName` first. Pass the node, not `node.ref`.      |
| `ast.ref.getSchema`   | The schema a ref points at, or the node itself                           |
| `ast.ref.isAlias`     | Whether a ref adds nothing and prints as its target name                 |
| `ast.ref.mergeSchema` | The ref merged with its schema, ref fields such as `description` winning |

`kubb/kit` also exports the name builders `childName` and `enumPropName`.

```typescript [ref.ts]
import { ast } from 'kubb/kit'

ast.ref.isAlias(petRef) // false, the ref adds a description
ast.ref.mergeSchema(petRef).description // 'The owner pet', from the ref
```

## `ast.graph` {#ast-graph}

`ast.graph` finds unused schemas to drop and circular ones to wrap in a lazy getter.

| Helper                       | Returns                                                                                                                |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `ast.graph.getRefNames`      | Every schema name a node refers to, at any depth                                                                       |
| `ast.graph.getImportedNames` | The ref names a printed schema imports. `{ checks: true }` adds refs inside `conditionals`, `contains`, and `content`. |
| `ast.graph.getUsedNames`     | The schema names operations reach, also through other schemas                                                          |
| `ast.graph.getCircularNames` | The schemas in a circular chain                                                                                        |

## `ast.file` {#ast-file}

| Helper                     | Returns                                                                                                                                                              |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ast.file.getNames`        | The names an `ImportNode` or `ExportNode` brings across                                                                                                              |
| `ast.file.getSpace`        | Whether a `SourceNode` is a `'type'` or a `'value'`                                                                                                                  |
| `ast.file.isExported`      | Whether a `SourceNode` is an exported declaration                                                                                                                    |
| `ast.file.getRelativePath` | The `./`- or `../`-prefixed module specifier that imports one file path from another                                                                                 |
| `ast.file.inline`          | Deprecated. `{ files, virtualPaths, problems }`, with virtual-file imports inlined. Give the [parser](/docs/5.x/reference/kit/parsers) an `inline` function instead. |

## `ast.mediaType` and `ast.http` {#ast-media-type}

| Helper                  | Returns                                                                                |
| ----------------------- | -------------------------------------------------------------------------------------- |
| `ast.mediaType.getBase` | The lowercase media type without parameters, from a media type string or content entry |
| `ast.mediaType.isJson`  | Whether it is `application/json`, `text/json`, or `+json`                              |
| `ast.http.isOperation`  | Whether an operation is HTTP with a path, narrowing it to have `method` and `path`     |
| `ast.operation.isReceived`   | Whether an operation has `direction: 'receive'`: a webhook, callback, or message       |
| `ast.operation.isCallback`   | Whether a received operation is a callback, narrowing it to have `callback`            |

## Printers {#printers}

`createPrinter` from `kubb/kit` returns a factory from printer options to a `Printer`. Its `overrides` map replaces the handlers of single schema types, and the `printer.nodes` option of the TypeScript, Zod, Valibot, and Faker plugins fills it, as [Printers](/docs/5.x/how-to/customize#printers) and [Import a custom codec](/extensions/kubb-labs/plugin-zod/guides/customization#import-a-custom-codec) show.

> [!WARNING]
> Pass overrides through `overrides`. Overrides spread into `nodes` hide the original handler from `this.base`.

### Printer handlers and context {#printer-handlers-and-context}

Key the map by schema `type`. Unmapped types keep the built-in handler.

```typescript [Type definition]
type PrinterNodes = Partial<{
  [K in SchemaType]: (this: Context, node: SchemaNodeByType[K], ctx?: Context) => Output | null
}>
```

A handler, and the root `print` override, gets the context as `this` and as an optional second argument for arrow functions: `array: (node, ctx) => ctx!.transform(node.items[0])`. That argument types `options` as `object`, so read typed options from `this.options`.

| `this` member                    | Does                                                                      |
| -------------------------------- | ------------------------------------------------------------------------- |
| `this.transform(node, options?)` | Prints a nested schema with every handler, overrides included             |
| `this.base(node, options?)`      | Runs the replaced built-in handler, to wrap its output                    |
| `this.options`                   | The resolved printer options, such as `arrayType` on `@kubb/plugin-ts`    |
| `this.parent`                    | The schema whose handler called `this.transform`, `undefined` at the root |
| `this.import(node)`              | Declares an import, as an `ast.factory.createImport()` node               |

Options passed to `this.transform` or `this.base` apply over `this.options` to that child only. During a build, a handler can take another plugin's names from [`from()`](/docs/5.x/reference/kit/templates#from) and pass each `name.import` to `this.import`, so a printer needs no `resolver` option. Outside a build, such as in a test, `from()` reports `KUBB_NO_CONTEXT`, so wrap the call in `withContext` with a mocked context.

> [!IMPORTANT]
> The built-in templates collect those imports. A custom template must call `printer.drainImports()` after printing.

## Less common cases {#less-common-cases}

### Schema search cache {#schema-search-cache}

A `cache` passed to `ast.schema.find` reuses answers across schemas. Keep one per predicate and `follow` value.

```typescript [find-cache.ts]
import { ast } from 'kubb/kit'

const dateCache = new WeakMap<ast.SchemaNode, ast.SchemaNode | null>()
ast.schema.find(schema, { follow: ['ref'], cache: dateCache, predicate: (node) => node.type === 'date' })
```
