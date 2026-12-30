---
layout: doc
title: Customize generated code
description: 'Change what a Kubb plugin generates without forking it: rename symbols and files with a resolver, rewrite schemas with a macro, or swap a printer.'
outline: [2, 3]
order: 3
navigation:
  title: Customize generated code
  icon: i-iconoir-magic-wand
---

# Customize generated code

Change what a plugin generates without forking it, in one of three ways:

| You want to change                                           | Use                          | Applies to                                                                          |
| ------------------------------------------------------------ | ---------------------------- | ----------------------------------------------------------------------------------- |
| The name of a type, function, or file, or where a file lands | [`resolver`](#resolvers)     | The plugin you set it on                                                            |
| The schema itself, such as a field type, a name, or metadata | [`macros`](#macros)          | [Every plugin, or one](#register-the-macro)                                         |
| The code printed for one schema type, such as `date`         | [`printer.nodes`](#printers) | `@kubb/plugin-ts`, `@kubb/plugin-zod`, `@kubb/plugin-valibot`, `@kubb/plugin-faker` |

Macros run before the resolver, so when a macro renames a node, the generated names, paths, and files follow.

> [!TIP]
> Write an override as a regular function, so it can read its context from `this`.

## Rename symbols and files {#resolvers}

A resolver names every symbol and file a plugin writes. Pass the methods you replace to the plugin's `resolver` option. The rest keep their defaults:

::code-group

```typescript [Prefix names]
import { pluginTs, resolverTs } from '@kubb/plugin-ts'

pluginTs({
  resolver: {
    // Calls the preset to keep PascalCase: Pet becomes ApiPet
    name(name) {
      return `Api${resolverTs.name(name)}`
    },
  },
})
```

```typescript [Rename and move files]
pluginFaker({
  resolver: {
    file: {
      // fixtures/Pet.mock.ts instead of mocks/createPet.ts
      baseName: ({ name, extname }) => `${name}.mock${extname}`,
      path: ({ baseName }) => `fixtures/${baseName}`,
    },
  },
})
```

```typescript [Query keys]
pluginReactQuery({
  resolver: {
    query: {
      // this.name() keeps the active naming rule: getPetByIdKey
      keyName(node) {
        return `${this.name(node.operationId)}Key`
      },
    },
  },
})
```

::

> [!WARNING]
> `file.path` replaces the plugin's `output.path` and `group` layout:
>
> - The path resolves against the root `output.path`, and must stay inside it.
> - A file outside the plugin's `output.path` is left out of that plugin's `index.ts` barrel.

| Method                              | Builds                                         | Plugin                                                                              |
| ----------------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------- |
| `name(name)`                        | Every identifier                               | All                                                                                 |
| `file.baseName({ name, extname })`  | A file name, extension included                | All                                                                                 |
| `file.path({ baseName, output })`   | The full file path                             | All                                                                                 |
| `query.keyName(node)`               | A query key, such as `getPetByIdQueryKey`      | `@kubb/plugin-react-query`, `@kubb/plugin-vue-query`, `@kubb/plugin-swr`            |
| `response.status(node, statusCode)` | A response name, such as `GetPetByIdStatus200` | `@kubb/plugin-ts`, `@kubb/plugin-zod`, `@kubb/plugin-valibot`, `@kubb/plugin-faker` |

- `@kubb/plugin-redoc` and `@kubb/plugin-barrel` have no `resolver` option.
- Each plugin's options page lists its own namespaces.
- [Resolver overrides](/docs/6.x/reference/kit/resolvers#resolver-overrides) has the signatures.

## Rewrite nodes with a macro {#macros}

A macro rewrites schema or operation nodes before any template runs.

::steps{level="3"}

### Define the macro

Call `defineMacro` from `kubb/kit`. Every plugin shares the same nodes, so return a new node instead of changing the input:

```typescript [macroUntagged.ts]
import { defineMacro } from 'kubb/kit'

export const macroUntagged = defineMacro({
  name: 'untagged',
  enforce: 'post',
  operation(node) {
    return node.tags?.length ? undefined : { ...node, tags: ['untagged'] }
  },
})
```

| Field                                      | Does                                                  |
| ------------------------------------------ | ----------------------------------------------------- |
| `name`                                     | Identifies the macro                                  |
| A callback per node kind, such as `schema` | Returns a replacement node, or `undefined` to keep it |
| `match`                                    | Skips nodes the macro does not care about             |
| `enforce: 'pre' \| 'post'`                 | Runs before or after macros without `enforce`         |

[Macro options and callbacks](/docs/6.x/reference/kit/ast#macro-options-and-callbacks) lists every callback.

### Register the macro

:::tabs

::::tabs-item{label="For every plugin"}

Pass the macro to the adapter. It runs right after the spec is parsed:

```typescript [kubb.config.ts]
import { defineConfig } from 'kubb/config'
import { adapterOas } from '@kubb/adapter-oas'
import { pluginTs } from '@kubb/plugin-ts'
import { macroUntagged } from './macroUntagged'

export default defineConfig({
  input: './petStore.yaml',
  output: { path: './src/gen' },
  adapter: adapterOas({ macros: [macroUntagged] }),
  plugins: [pluginTs()],
})
```

Keep an adapter macro free of state, such as a counter. A config with `shared` is parsed twice.

::::

::::tabs-item{label="For one plugin"}

Pass the macro in the plugin's `macros` option:

```typescript [kubb.config.ts]
pluginTs({ macros: [macroUntagged] })
```

It runs after the adapter's macros, and never changes the nodes another plugin sees.

::::

::::tabs-item{label="In your own plugin"}

Return the user's `macros` option as the [`macros` part](/docs/6.x/reference/kit/plugins#plugin-parts) from `setup`:

```typescript
macros: [macroUntagged, ...(options.macros ?? [])],
```

Within one `enforce` group, macros run in list order, so the user's macros run after the plugin's.

::::

:::

::

### Rename a schema

Rename the declaration and set `targetName` on every ref in one macro. Register it on the adapter, so every plugin that reads the schema sees the new name.

> [!WARNING]
> When you rename only the declaration, every `$ref` keeps the old name. Imports then point at a file the plugin no longer writes.

```typescript [macroRenameSchema.ts]
import { ast, defineMacro } from 'kubb/kit'

export function macroRenameSchema({ from, to }: { from: string; to: string }) {
  return defineMacro({
    name: `rename-schema-${from}-${to}`,
    schema(node) {
      const refNode = ast.schema.narrow(node, 'ref')
      if (!refNode) return node.name === from ? { ...node, name: to } : undefined

      // A ref node can be the declaration, a pointer to it, or both.
      const renamesDeclaration = refNode.name === from
      const renamesTarget = ast.ref.getName(refNode) === from
      if (!renamesDeclaration && !renamesTarget) return undefined

      return {
        ...refNode,
        ...(renamesDeclaration ? { name: to } : {}),
        ...(renamesTarget ? { targetName: to } : {}),
      }
    },
  })
}
```

Pass it to the adapter:

```typescript
adapter: adapterOas({ macros: [macroRenameSchema({ from: 'Order', to: 'StoreOrder' })] }),
```

### Keep the path casing in operation names

An operation without an `operationId` gets one from its method and lowercased path. This macro restores the casing of the path, so `GET /api/doc/{documentName}` generates `getApiDocDocumentName`, not `getApiDocDocumentname`:

```typescript [macroOperationIdCasing.ts]
import { defineMacro } from 'kubb/kit'

export const macroOperationIdCasing = defineMacro({
  name: 'operation-id-casing',
  operation(node) {
    if (!node.method || !node.path) return undefined
    const slug = node.path
      .split(/[^a-zA-Z0-9]+/)
      .filter(Boolean)
      .join('-')
    const operationId = `${node.method.toLowerCase()}_${slug}`

    return node.operationId === operationId.toLowerCase() ? { ...node, operationId } : undefined
  },
})
```

Register it on the adapter, so every plugin uses the same names. It also rewrites an `operationId` you declared, when that equals the lowercased one.

::accordion

:::accordion-item{label="Which names does this macro not change?"}

- A path whose parameters [`pathParamsCasing`](/extensions/kubb-labs/adapter-oas/options#pathparamscasing) renamed.
- Named enums inside an operation, because the adapter names them before macros run.

:::

:::accordion-item{label="What if two paths get the same name?"}
Paths such as `/fooBar` and `/foo-bar` do, without a warning. Kubb writes both operations to one file and numbers the second one, such as `getFooBar2`.
:::

::

### Use the built-in macros

`kubb/kit` exports [built-in macros](/docs/6.x/reference/kit/ast#macros) such as `macroDedupeUnion` and `macroDiscriminatorEnum`. Combine them with your own:

```typescript
pluginTs({
  macros: [macroDedupeUnion, macroDiscriminatorEnum({ propertyName: 'kind', values: ['cat', 'dog'] })],
})
```

## Swap a printer {#printers}

`printer.nodes` replaces the handler that prints one schema type, such as `date` or `object`:

::code-group

```typescript [plugin-ts]
pluginTs({
  printer: {
    nodes: {
      // A JavaScript Date instead of string
      date: () => 'Date',
    },
  },
})
```

```typescript [plugin-zod]
pluginZod({
  printer: {
    nodes: {
      date: () => 'z.iso.date()',
      // Decorate the default output. Nested nodes still print through the regular handlers.
      object(node) {
        return `${this.base(node)}.openapi(${JSON.stringify({ description: node.description })})`
      },
    },
  },
})
```

::

| Plugin                 | A handler returns, as a string               |
| ---------------------- | -------------------------------------------- |
| `@kubb/plugin-ts`      | A TypeScript type                            |
| `@kubb/plugin-zod`     | A Zod expression, Zod Mini with `mini: true` |
| `@kubb/plugin-valibot` | A Valibot expression                         |
| `@kubb/plugin-faker`   | A Faker expression                           |

A handler can use these, and [more](/docs/6.x/reference/kit/ast#printer-handlers-and-context):

| In a handler           | Does                                         |
| ---------------------- | -------------------------------------------- |
| `this.transform(node)` | Prints a nested node                         |
| `this.base(node)`      | Returns the built-in output                  |
| `this.options`         | Holds the printer options                    |
| `this.import`          | Adds an import, for a name from another file |

::accordion

:::accordion-item{label="Can I use an arrow function?"}
Yes, in a printer handler and a macro callback, which also get the context as second argument. In a printer handler it is typed as optional, so assert it with `!`: `(node, ctx) => ctx!.base(node)`.
:::

:::accordion-item{label="Can I use ts.factory in @kubb/plugin-ts?"}
Not on the output of `this.transform(node)` and `this.base(node)`, which return strings. Build the type as a string.
:::

:::accordion-item{label="How do I print requests and responses differently in @kubb/plugin-zod?"}

- `this.options.direction` is `'decode'` for response schemas, and `'encode'` for request bodies and parameters.
- For handlers in their own variable, type it as `PrinterZodNodes`, so `this` has types.

[Encode custom types](/extensions/kubb-labs/plugin-zod/guides/customization#encode-custom-types) shows an example.

:::

::
