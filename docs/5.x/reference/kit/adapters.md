---
layout: doc
title: Adapters - Turn a spec into the Kubb AST
description: Build a Kubb adapter with defineExtension and kind adapter. It converts an input spec into the universal AST. Covers match, parse, and the Adapter interface.
outline:
  - 2
  - 3
order: 5
navigation:
  title: Adapters
  icon: i-iconoir-link
---

# Adapters

An adapter turns a spec into the [`InputNode`](/docs/5.x/reference/kit/ast#node-tree) every plugin reads. Define one with [`defineExtension`](/docs/5.x/reference/kit/extensions#define-extension) and `kind: 'adapter'`.

> [!TIP]
> For OpenAPI 2.0 to 3.2, `defineConfig` sets the official [`@kubb/adapter-oas`](/extensions/kubb-labs/adapter-oas) when the config has no `adapter`. Write one only for another spec, such as AsyncAPI.

## Adapter definition {#adapter-definition}

Write `match` and `parse`. Kubb reads the file or URL, bundles the `$ref`s to other files under the [security rules](/docs/5.x/reference/security), caches the result, and finds the line of a problem.

> [!WARNING]
> Adapters are experimental and can change in a minor release.

```typescript [adapterEvents.ts]
import { ast, defineExtension } from 'kubb/kit'

export const adapterEvents = defineExtension({
  kind: 'adapter',
  meta: { name: 'events' },
  match: (value) => 'asyncapi' in value,
  parse({ document }) {
    const messages = document.entries<{ payload: { type: 'string' } }>('#/components/messages')

    return {
      schemas: messages.map(({ key, value, pointer }) => ast.factory.createSchema({ type: value.payload.type, name: key, pointer })),
    }
  },
})
```

::field-group

:::field{name="match" type="(value: Record<string, unknown>) => boolean" required}
Returns `true` for a spec this adapter reads. Otherwise the build stops with [`KUBB_INVALID_DOCUMENT`](/docs/5.x/reference/diagnostics#kubb-invalid-document).
:::

:::field{name="parse" type="(context: AdapterContext) => PossiblePromise<Partial<InputNode>>" required}
Gets `{ document, options, schemas, waitUntil }` and returns `schemas`, `operations` and `meta`, each optional.
:::

:::field{name="read" type="(text: string) => unknown"}
Turns the text into data, for a format that is not YAML or JSON, such as GraphQL. Kubb then follows no `$ref` to another file and finds no line.
:::

:::field{name="upgrade" type="(value: Record<string, unknown>) => PossiblePromise<TDocument>"}
Turns an older version of the spec into the one `parse` reads.
:::

:::field{name="jsonSchema" type="(context: { document, options }) => { definitions?, names? }"}
Tells where the spec keeps its named schemas. `definitions` lists the places, such as `['#/components/schemas', '#/$defs']`. `names` replaces them when the adapter chooses the names itself.
:::

:::field{name="rules" type="(context: { document, options }) => Array<SchemaRule>"}
Reads what the spec adds to JSON Schema, or a schema that is not JSON Schema at all. See [Rules](#rules).
:::

:::field{name="setup" type="(options: TOptions) => TResolvedOptions"}
Resolves the user's options. Kubb adds a `macros` option to them.
:::

:::field{name="validate" type="(context: { document, options, throwOnError? }) => Promise<void>"}
Checks the document for [`kubb validate`](/docs/5.x/reference/commands/validate). Throws on a problem when `throwOnError` is set. Without `validate`, the command only checks that the spec parses and `match` accepts it.
:::

::

### Document {#document}

`document.value` is the whole spec. Two methods read parts of it:

| Method             | Returns                                                                                                                                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `entries(pointer)` | The items of a map as `{ key, name, value, pointer }`, with every `$ref` followed. Keywords next to a `$ref` are left out.                                                                                                      |
| `resolve(ref)`     | The target of a `#/...` ref as `{ name, value, pointer }`. A ref without a target reports [`KUBB_REF_NOT_FOUND`](/docs/5.x/reference/diagnostics#kubb-ref-not-found) and returns `undefined`, or throws outside a build. |

`waitUntil(promise)` keeps the build open for work next to `parse`, such as a check in a worker. A promise that rejects fails the build.

### Schemas {#schemas}

`schemas` collects the schemas that plugins read. It takes JSON Schemas, as in OpenAPI and AsyncAPI, and nodes you build with `ast.factory`, as for GraphQL or SQL.

```typescript [adapterEvents.ts]
import { defineExtension, type SchemaObject } from 'kubb/kit'

export const adapterEvents = defineExtension({
  kind: 'adapter',
  meta: { name: 'events' },
  match: (value) => 'asyncapi' in value,
  parse({ document, schemas }) {
    for (const { key, value, pointer } of document.entries<{ payload: SchemaObject }>('#/components/messages')) {
      schemas.add({ name: key, schema: value.payload, pointer: `${pointer}/payload` })
    }

    return {}
  },
})
```

| Method                               | Returns                                                                                                                   |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `add({ name, schema, pointer? })`    | A reference to the JSON Schema, which Kubb adds to the tree under `name`.                                                 |
| `add({ name, node, pointer? })`      | The same for a `SchemaNode` you build with `ast.factory`.                                                                 |
| `parse({ schema, name?, pointer? })` | The `SchemaNode` of a JSON Schema for the place it is used, such as a parameter. `name` starts the name of an enum in it. |

- Pass `pointer`, the place of the schema in the spec, and Kubb shows the line of a problem.
- A taken name gets a number, such as `Pet2`, and every reference follows. A JSON Schema that is only a `$ref` to a named schema gets no second name.
- List the places of named schemas, such as `#/components/schemas`, in `definitions` of `jsonSchema`. Kubb then adds a schema from there as soon as a `$ref` points to it. A `$ref` to any other place is read where it is used.
- A schema that `parse` returns replaces an added one with the same name. A reference that `add` returned before keeps the schema it was made with.
- To let users change how schemas are read, return `dateType`, `integerType`, `unknownType`, `emptySchemaType` or `enumSuffix` from `setup`. They work like the [options of the OpenAPI adapter](/extensions/kubb-labs/adapter-oas).

### Rules {#rules}

Kubb reads plain JSON Schema and knows no keyword of OpenAPI, AsyncAPI or any other spec. Return rules from `rules` for what your spec adds. A rule has two functions:

- `match(context)` returns `true` when the rule reads this schema.
- `convert(context)` returns the `SchemaNode`.

Kubb tries your rules in order, then its own for JSON Schema. The first rule that matches builds the node. In `convert`, two functions hand the work back to Kubb:

| Function                   | Does                                                                                                           |
| -------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `next(schema?)`            | Goes on with the rules after this one. Pass a changed copy of the schema to read that copy.                    |
| `parse({ schema, name? })` | Reads a nested schema, such as the type of a column, from the first rule on.                                   |

This adapter reads `nullable: true`, and the `discriminator` of AsyncAPI, which is the name of a property:

```typescript [adapterEvents.ts]
import { createDiscriminatorRule, defineExtension, type SchemaObject, type SchemaRule } from 'kubb/kit'

type Nullable = { nullable?: boolean }

const nullableRule: SchemaRule = {
  match: ({ schema }) => 'nullable' in schema,
  convert: ({ schema, next }) => ({ ...next(), nullable: (schema as Nullable).nullable || undefined }),
}

const discriminatorRule = createDiscriminatorRule({
  keyword: 'discriminator',
  read: (value) => (typeof value === 'string' ? { propertyName: value } : undefined),
})

export const adapterEvents = defineExtension({
  kind: 'adapter',
  meta: { name: 'events' },
  match: (value) => 'asyncapi' in value,
  jsonSchema: () => ({ definitions: ['#/components/schemas'] }),
  rules: () => [nullableRule, discriminatorRule],
  parse({ document, schemas }) {
    for (const { key, value, pointer } of document.entries<{ payload: SchemaObject }>('#/components/messages')) {
      schemas.add({ name: key, schema: value.payload, pointer: `${pointer}/payload` })
    }

    return {}
  },
})
```

A schema does not have to be JSON Schema. This rule reads the table of a database, and `parse` reads each column with the same rules:

```typescript [tableRule.ts]
import { ast, type SchemaRule } from 'kubb/kit'

type Table = { columns: Record<string, { notNull?: boolean }> }

export const tableRule: SchemaRule = {
  match: ({ schema }) => 'columns' in schema,
  convert({ schema, name, parse }) {
    const { columns } = schema as Table
    const properties = Object.entries(columns).map(([column, value]) =>
      ast.factory.createProperty({ name: column, required: !!value.notNull, schema: parse({ schema: value }) }),
    )

    return ast.factory.createSchema({ type: 'object', name, properties })
  },
}
```

Kubb leaves a keyword it does not know to your rules. Without a rule for it, the keyword only describes the schema.

Two helpers cover what several specs share:

::field-group

:::field{name="createDiscriminatorRule" type="({ keyword, read, mode?, narrowBase? }) => SchemaRule"}
Reads a keyword that tells the members of a `oneOf` or `anyOf` apart by one property. `read` turns its value into `{ propertyName?, mapping?, defaultRef? }`. `mapping` gives the `$ref` for each value of the property, and `defaultRef` the one for any other value.
:::

:::field{name="plainRefRule" type="SchemaRule"}
Ignores the keywords next to a `$ref` when it reads the target, as JSON Schema does up to draft 7.
:::

::

### Options {#options}

Pass the types of the options and the spec through `AdapterType`: the name, the user's options, the resolved options, and the spec. `parse` then gets typed `options` and `document`.

```typescript [adapterEvents.ts]
import { ast, defineExtension, type AdapterType } from 'kubb/kit'

type Spec = { asyncapi: string; components?: { messages?: Record<string, { payload: { type: 'string' } }> } }
type AdapterEvents = AdapterType<'events', { prefix?: string }, { prefix: string }, Spec>

export const adapterEvents = defineExtension<AdapterEvents>({
  kind: 'adapter',
  meta: { name: 'events' },
  setup: ({ prefix = '' }) => ({ prefix }),
  match: (value) => 'asyncapi' in value,
  parse: ({ document, options }) => ({
    schemas: Object.entries(document.value.components?.messages ?? {}).map(([key, { payload }]) =>
      ast.factory.createSchema({ type: payload.type, name: `${options.prefix}${key}` }),
    ),
  }),
})
```

```typescript [kubb.config.ts]
import { defineConfig } from 'kubb/config'
import { pluginTs } from '@kubb/plugin-ts'
import { adapterEvents } from './adapterEvents.ts'

export default defineConfig({
  input: './asyncapi.yaml',
  output: { path: './src/gen' },
  adapter: adapterEvents({ prefix: 'Event' }),
  plugins: [pluginTs()],
})
```

## Adapter members {#adapter-members}

`adapterEvents()` returns an `Adapter`, an object with these members. For input that is not a file or URL, such as a database, write that object yourself.

| Member     | Type                                                                                                     | Required | Purpose                                                                                                                                                                                                                                                            |
| ---------- | -------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `name`     | `string`                                                                                                 | Yes      | Unique name, such as `'events'`.                                                                                                                                                                                                                                   |
| `options`  | `TOptions`                                                                                               | Yes      | The user's options, before defaults. Use `{}` without options.                                                                                                                                                                                                     |
| `parse`    | `(source: AdapterSource, options?: { signal?; harness? }) => MaybePromise<{ node, document, sources? }>` | Yes      | Returns the AST `node`, the `document`, and the `sources` read. Throw a clear message on invalid input. Read `$ref`s through `harness.read` and `harness.fetch` so the [security rules](/docs/5.x/reference/security) apply; without `harness`, any file and host. |
| `validate` | `(input: string, options?: { throwOnError?; harness? }) => Promise<void>`                                | Yes      | Validates the document at a path or URL. Throws on invalid input when [`kubb validate`](/docs/5.x/reference/commands/validate) passes `throwOnError: true`. `harness` works as in `parse`.                                                                         |
| `settle`   | `() => Promise<void>`                                                                                    | No       | Awaits work `parse` left running, such as worker validation, before `kubb:build:end`. A rejection fails the build.                                                                                                                                                 |
| `locate`   | `(source: string, location: DiagnosticLocation) => { start; end } \| undefined`                          | No       | Finds a diagnostic for a CLI code frame, as zero-based UTF-16 offsets, `end` exclusive.                                                                                                                                                                            |
| `macros`   | `ReadonlyArray<Macro>`                                                                                   | No       | [Macros](/docs/5.x/how-to/customize#macros) Kubb runs on the parsed `node`, before any plugin reads it. Return the user's `macros` option here, and do not apply it in `parse`.                                                                                    |

`AdapterSource` is `{ type: 'path'; path }` or `{ type: 'data'; data; root? }`, where relative `$ref`s resolve from `root`.

## Test an adapter {#test-an-adapter}

Two helpers test the `node` that calling the adapter's `parse` returns. A build runs neither.

```typescript [adapterEvents.test.ts]
import { assertTree, snapshotTree } from 'kubb/kit'
import { expect, it } from 'vitest'
import { adapterEvents } from './adapterEvents.ts'

it('keeps the tree of the spec', async () => {
  const { node } = await adapterEvents().parse({ type: 'path', path: './mocks/spec.yaml' })
  assertTree(node)

  expect(snapshotTree(node)).toMatchSnapshot()
})
```

`assertTree` throws [`KUBB_INVALID_TREE`](/docs/5.x/reference/diagnostics#kubb-invalid-tree) with the first 20 problems when the tree breaks a rule:

- Every schema in `schemas` has a `name`, used once.
- Every ref points at a schema in `schemas`.
- An operation has each parameter once per location, and each response status once.
- The tree is plain data without loops. Dates are allowed.

`snapshotTree` returns a short plain object with `meta`, `schemas` and `operations`. This is the `schemas` part for a `Tree` that references itself, as YAML:

```yaml
schemas:
  Tree:
    type: object
    properties:
      parent?: $Tree
      children?:
        type: array
        items:
          - $Tree
```

- `$Tree` is a ref to `Tree`, and `parent?` is an optional property. A `?` in a name is written as `\?`, and a `\` as `\\`.
- Left out: values that follow from the schema type or the property, each `kind` and `pointer`, the schema a ref embeds, and empty `parameters`, `content`, `tags` and `keysToOmit`.
- Not visible in a snapshot: a missing schema `name` that its property implies, and the order of properties.

## Adapter naming {#adapter-naming}

| Surface             | Pattern                                            | Example             |
| ------------------- | -------------------------------------------------- | ------------------- |
| npm package         | `@<scope>/adapter-<name>` or `kubb-adapter-<name>` | `@kubb/adapter-oas` |
| `meta.name`         | Spec identifier, lowercase                         | `'oas'`             |
| Factory             | `adapter<Name>`                                    | `adapterOas`        |
| Name constant       | `adapter<Name>Name`                                | `adapterOasName`    |
| `AdapterType` alias | `Adapter<Name>`                                    | `AdapterOas`        |
