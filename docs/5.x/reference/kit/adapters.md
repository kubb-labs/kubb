---
layout: doc
title: Adapters - Turn a spec into the Kubb AST
description: Build a Kubb adapter with defineExtension and kind adapter. It converts an input spec into the universal AST. Covers the Adapter interface.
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

`setup` resolves the user's options, and `build` returns the adapter. [`meta`](/docs/5.x/reference/kit/extensions#meta) and the [factory statics](/docs/5.x/reference/kit/extensions#factory-statics) work as for every extension.

```typescript [adapterCustom.ts]
import { ast, defineExtension, type AdapterFactoryOptions } from 'kubb/kit'

export const adapterCustom = defineExtension<AdapterFactoryOptions<'custom', { strict?: boolean }, { strict: boolean }>>({
  kind: 'adapter',
  meta: { name: 'custom' },
  setup: (options) => ({ strict: options.strict ?? false }),
  build: () => ({
    document: null,
    async parse(_source) {
      return { node: ast.factory.createInput({ schemas: [], operations: [] }), document: null, sources: [] }
    },
    async validate() {},
  }),
})
```

### Adapter members {#adapter-members}

| Member     | Type                                                                                                    | Required | Purpose                                                                                                                                                                                                                                                            |
| ---------- | ------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `parse`    | `(source: AdapterSource, options?: { signal?; harness? }) => MaybePromise<{ node, document, sources }>` | Yes      | Returns the AST `node`, the `document`, and the `sources` read. Throw a clear message on invalid input. Read `$ref`s through `harness.read` and `harness.fetch` so the [security rules](/docs/5.x/reference/security) apply; without `harness`, any file and host. |
| `validate` | `(input: string, options?: { throwOnError?; harness? }) => Promise<void>`                               | Yes      | Validates the document at a path or URL. Throws on invalid input when [`kubb validate`](/docs/5.x/reference/commands/validate) passes `throwOnError: true`. `harness` works as in `parse`.                                                                         |
| `document` | `TDocument \| null`                                                                                     | Yes      | Deprecated: return it from `parse`. `null` before parsing.                                                                                                                                                                                                         |
| `settle`   | `() => Promise<void>`                                                                                   | No       | Awaits work `parse` left running, such as worker validation, before `kubb:build:end`. Must not reject.                                                                                                                                                             |
| `locate`   | `(source: string, location: DiagnosticLocation) => { start; end } \| undefined`                         | No       | Finds a diagnostic for a CLI code frame, as zero-based UTF-16 offsets, `end` exclusive.                                                                                                                                                                            |
| `macros`   | `ReadonlyArray<Macro>`                                                                                  | No       | [Macros](/docs/5.x/how-to/customize#macros) Kubb runs on the parsed `node`, before any plugin reads it. Return the user's `macros` option here, and do not apply it in `parse`.                                                                                    |
| `sources`  | `Array<string>`                                                                                         | No       | Deprecated: return them from `parse`.                                                                                                                                                                                                                              |

`AdapterSource` is `{ type: 'path'; path }` or `{ type: 'data'; data; root? }`, where relative `$ref`s resolve from `root`.

## Test an adapter {#test-an-adapter}

`assertValidInputNode(node)` throws [`KUBB_INVALID_INPUT_NODE`](/docs/5.x/reference/diagnostics#kubb-invalid-input-node) when the tree breaks a rule plugins rely on. Call it in the tests of your adapter, on the `node` from `parse`. A build does not run it. The `parse` in the example above ignores its source, so make it read the spec before you use these tests.

```typescript [adapterCustom.test.ts]
import { assertValidInputNode } from 'kubb/kit'
import { expect, it } from 'vitest'
import { adapterCustom } from './adapterCustom.ts'

it('returns a tree plugins can read', async () => {
  const { node } = await adapterCustom().parse({ type: 'path', path: './mocks/spec.yaml' })

  expect(() => assertValidInputNode(node)).not.toThrow()
})
```

It checks these rules, and the message lists the first 20 problems:

- Every schema in `schemas` has a `name`, and each name is used once.
- Every ref points at a schema in `schemas`.
- An operation has each parameter once per location, and each response status once.
- The tree is plain data without loops: objects, arrays, strings, numbers, booleans, `null`, and dates.

`summarizeInputNode(node)` turns the tree into a short plain object for a snapshot. One spec file with a case per rule of your adapter then covers `parse`, and a change to a field that the summary shows appears as a diff.

```typescript [adapterCustom.test.ts]
import { summarizeInputNode } from 'kubb/kit'
import { expect, it } from 'vitest'
import { adapterCustom } from './adapterCustom.ts'

it('keeps the tree of the spec', async () => {
  const { node } = await adapterCustom().parse({ type: 'path', path: './mocks/spec.yaml' })

  expect(summarizeInputNode(node)).toMatchSnapshot()
})
```

The summary has three parts: `meta`, `schemas` and `operations`. This is the `schemas` part for a `Tree` schema that references itself, written as YAML:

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

`$Tree` is a ref to `Tree`, and `parent?` is an optional property. In a property name, a `?` is written as `\?` and a `\` as `\\`. The summary leaves out each value that follows from the type of a schema or from the property that holds it. It also leaves out the `kind` and `pointer` of every node, the schema a ref embeds, and the empty `parameters`, `content`, `tags` and `keysToOmit` of an operation.

Two changes do not show in a snapshot. A schema without a `name` looks the same as one with the name its property gives it, and `toMatchSnapshot` sorts the properties by name.

## Adapter naming {#adapter-naming}

| Surface                       | Pattern                                            | Example             |
| ----------------------------- | -------------------------------------------------- | ------------------- |
| npm package                   | `@<scope>/adapter-<name>` or `kubb-adapter-<name>` | `@kubb/adapter-oas` |
| `meta.name`                   | Spec identifier, lowercase                         | `'oas'`             |
| Factory                       | `adapter<Name>`                                    | `adapterOas`        |
| Name constant                 | `adapter<Name>Name`                                | `adapterOasName`    |
| `AdapterFactoryOptions` alias | `Adapter<Name>`                                    | `AdapterOas`        |
