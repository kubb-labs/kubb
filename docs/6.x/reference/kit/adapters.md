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

An adapter turns a spec into the [`InputNode`](/docs/6.x/reference/kit/ast#node-tree) every plugin reads. Define one with [`defineExtension`](/docs/6.x/reference/kit/extensions#define-extension) and `kind: 'adapter'`.

> [!TIP]
> For OpenAPI 2.0 to 3.2, `defineConfig` sets the official [`@kubb/adapter-oas`](/extensions/kubb-labs/adapter-oas) when the config has no `adapter`. Write one only for another spec, such as AsyncAPI.

## Adapter definition {#adapter-definition}

Write `match` and `parse`. Kubb does the rest:

- Reads the file or URL, and bundles the `$ref`s to other files.
- Caches the result.
- Finds the line of a problem.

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
Returns `true` for a spec this adapter reads. Otherwise the build stops with [`KUBB_INVALID_DOCUMENT`](/docs/6.x/reference/diagnostics#kubb-invalid-document).
:::

:::field{name="parse" type="(context: AdapterContext) => PossiblePromise<Partial<InputNode>>" required}
Gets `{ document, options }` and returns `schemas`, `operations` and `meta`, each optional.
:::

:::field{name="read" type="(text: string) => unknown"}
Turns the text into data, for a format that is not YAML or JSON, such as GraphQL. Kubb then follows no `$ref` to another file, and finds no line.
:::

:::field{name="upgrade" type="(value: Record<string, unknown>) => PossiblePromise<TDocument>"}
Turns an older version of the spec into the one `parse` reads.
:::

:::field{name="setup" type="(options: TOptions) => { options: TResolvedOptions } | void"}
Resolves the user's options, which also take a `macros` option that Kubb adds.

- Return `{ options }`, and `parse` gets them merged onto the user's options.
- Return nothing, and `parse` gets the user's options.

:::

:::field{name="validate" type="(context: { document, options, throwOnError? }) => Promise<void>"}
Checks the document for [`kubb validate`](/docs/6.x/reference/commands/validate), and throws on a problem when `throwOnError` is set. Without it, the command only checks that the spec parses and `match` accepts it.
:::

::

### Document {#document}

`document.value` is the whole spec. Two methods read parts of it:

::field-group

:::field{name="entries" type="(pointer) => Array<{ key, name, value, pointer }>"}
The items of a map, with every `$ref` followed. Empty without that map. An item whose `$ref` has no target is left out, and reported as in `resolve`.
:::

:::field{name="resolve" type="(ref) => { name, value, pointer } | undefined"}
The target of a `#/...` ref. A ref without a target reports [`KUBB_REF_NOT_FOUND`](/docs/6.x/reference/diagnostics#kubb-ref-not-found) and returns `undefined`. Outside a build, it throws.
:::

::

### Options {#options}

`AdapterType` takes the name, the user's options, the resolved options, and the spec. `parse` then gets typed `options` and `document`.

```typescript [adapterEvents.ts]
import { ast, defineExtension, type AdapterType } from 'kubb/kit'

type Spec = { asyncapi: string; components?: { messages?: Record<string, { payload: { type: 'string' } }> } }
type AdapterEvents = AdapterType<'events', { prefix?: string }, { prefix: string }, Spec>

export const adapterEvents = defineExtension<AdapterEvents>({
  kind: 'adapter',
  meta: { name: 'events' },
  setup: ({ prefix = '' }) => ({ options: { prefix } }),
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

::field-group

:::field{name="name" type="string" required}
Unique name, such as `'events'`.
:::

:::field{name="meta" type="ExtensionMeta" required}
The [`meta`](/docs/6.x/reference/kit/extensions#meta), with the same `name`. Without `meta.name`, the build fails with [`KUBB_INVALID_PLUGIN_OPTIONS`](/docs/6.x/reference/diagnostics#kubb-invalid-plugin-options).
:::

:::field{name="options" type="TOptions" required}
The user's options, before defaults, or `{}`.
:::

:::field{name="parse" type="(source: AdapterSource, options?: { signal? }) => PossiblePromise<{ node, document, sources? }>" required}
Returns the AST `node`, the source `document` or `null`, and the `sources` it read. Throw a clear message on invalid input.
:::

:::field{name="validate" type="(input: string, options?: { throwOnError?; root? }) => Promise<void>" required}
Validates the document at a path or URL. [`kubb validate`](/docs/6.x/reference/commands/validate) passes `throwOnError: true`: throw on invalid input then. `root` works as in `AdapterSource`.
:::

:::field{name="settle" type="() => Promise<void>"}
Waits for work that `parse` left running, such as validation in a worker, before Kubb reports the build as done. A rejection fails the build.
:::

:::field{name="locate" type="(source: string, location: DiagnosticLocation) => { start; end } | undefined"}
Finds a diagnostic for a CLI code frame, as zero-based UTF-16 offsets, `end` exclusive.
:::

:::field{name="macros" type="ReadonlyArray<Macro>"}
[Macros](/docs/6.x/how-to/customize#macros) Kubb runs on the parsed `node`, before any plugin reads it. Return the user's `macros` option here, and do not apply it in `parse`.
:::

::

`AdapterSource` is one of these:

| Source                          | Holds          | `root`                                                                   |
| ------------------------------- | -------------- | ------------------------------------------------------------------------ |
| `{ type: 'path'; path; root? }` | A file or URL  | The folder of a git checkout. Refuse a `$ref` to a local file outside it |
| `{ type: 'data'; data; root? }` | An inline spec | The folder that relative `$ref`s resolve from                            |

## Test an adapter {#test-an-adapter}

Two helpers test the `node` that `parse` returns. A build runs neither.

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

`assertTree` throws [`KUBB_INVALID_TREE`](/docs/6.x/reference/diagnostics#kubb-invalid-tree), with the first 20 problems, when the tree breaks a rule:

- Every schema in `schemas` has a `name`, used once.
- Every ref points at a schema in `schemas`.
- An operation has each parameter once per location, and each response status once.
- The tree is plain data without loops. Dates are allowed.

`snapshotTree` returns a short plain object with `meta`, `schemas` and `operations`. A `Tree` that references itself gives this, as YAML:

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

- `$Tree` is a ref to `Tree`.
- `parent?` is an optional property. A `?` in a name is written as `\?`, and a `\` as `\\`.

::accordion

:::accordion-item{label="What does a snapshot leave out?"}

- Values that follow from the schema type or the property.
- Each `kind` and `pointer`, and the schema a ref embeds.
- Empty `parameters`, `content`, `tags` and `keysToOmit`.

:::

:::accordion-item{label="Which differences does a snapshot not show?"}
A missing schema `name` that its property implies, and the order of properties.
:::

::

## Adapter naming {#adapter-naming}

| Surface             | Pattern                                            | Example             |
| ------------------- | -------------------------------------------------- | ------------------- |
| npm package         | `@<scope>/adapter-<name>` or `kubb-adapter-<name>` | `@kubb/adapter-oas` |
| `meta.name`         | Spec identifier, lowercase                         | `'oas'`             |
| Factory             | `adapter<Name>`                                    | `adapterOas`        |
| Name constant       | `adapter<Name>Name`                                | `adapterOasName`    |
| `AdapterType` alias | `Adapter<Name>`                                    | `AdapterOas`        |
