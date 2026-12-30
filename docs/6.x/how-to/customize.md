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

| You want to change                                              | Use                          | Applies to                                                                                       |
| --------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------ |
| What a type, function, or file is called, or where a file lands | [`resolver`](#resolvers)     | The plugin you set it on                                                                         |
| The schema itself, such as a field type, a name, or metadata    | [`macros`](#macros)          | Every plugin with [`adapterOas({ macros })`](#register-the-macro), or the plugins you pass it to |
| The code printed for one schema type, such as `date`            | [`printer.nodes`](#printers) | `@kubb/plugin-ts`, `@kubb/plugin-zod`, `@kubb/plugin-valibot`, `@kubb/plugin-faker`              |

Macros run before the resolver, so when a macro renames a node, the generated names, paths, and files follow.

> [!TIP]
> Write an override as a regular function to read its context from `this`. A macro callback and a printer handler also get the context as their second argument, so an arrow function works there. In a printer handler, assert it with `!`, since it is typed as optional: `(node, ctx) => ctx!.base(node)`.

## Rename symbols and files {#resolvers}

A resolver names every symbol and file a plugin writes. Pass only the methods you replace to the plugin's `resolver` option. The rest keep their defaults.

| Method                              | Builds                                         | Plugin                                                                              |
| ----------------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------- |
| `name(name)`                        | Every identifier                               | All                                                                                 |
| `file.baseName({ name, extname })`  | A file name, extension included                | All                                                                                 |
| `file.path({ baseName, output })`   | The full file path                             | All                                                                                 |
| `query.keyName(node)`               | A query key, such as `getPetByIdQueryKey`      | `@kubb/plugin-react-query`, `@kubb/plugin-vue-query`, `@kubb/plugin-swr`            |
| `response.status(node, statusCode)` | A response name, such as `GetPetByIdStatus200` | `@kubb/plugin-ts`, `@kubb/plugin-zod`, `@kubb/plugin-valibot`, `@kubb/plugin-faker` |

`@kubb/plugin-redoc` and `@kubb/plugin-barrel` have no `resolver` option. Each plugin's options page lists its own namespaces. [Resolver overrides](/docs/6.x/reference/kit/resolvers#resolver-overrides) has the signatures, and [`resolver`](/docs/6.x/reference/plugin-options#resolver) the shared members.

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
> `file.path` replaces the plugin's `output.path` and `group` layout. The returned path resolves against the root `output.path` and must stay inside it. A file moved out of the plugin's `output.path` is left out of that plugin's `index.ts` barrel.

## Rewrite nodes with a macro {#macros}

A macro rewrites schema or operation nodes before any template runs.

::steps{level="3"}

### Define the macro

Call `defineMacro` from `kubb/kit`. [Macro options and callbacks](/docs/6.x/reference/kit/ast#macro-options-and-callbacks) lists every callback.

| Field                                      | Does                                                  |
| ------------------------------------------ | ----------------------------------------------------- |
| `name`                                     | Identifies the macro                                  |
| A callback per node kind, such as `schema` | Returns a replacement node, or `undefined` to keep it |
| `match`                                    | Skips nodes the macro does not care about             |
| `enforce: 'pre' \| 'post'`                 | Runs before or after macros without `enforce`         |

Every plugin shares the same AST nodes, so return a new node instead of mutating the input:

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

### Register the macro

Pass the macro to the adapter to change what every plugin sees. It runs right after the spec is parsed:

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

Keep an adapter macro free of state, such as a counter, since a config with `shared` is parsed twice.

Pass it in a plugin's `macros` option to change only that plugin. These macros run after the adapter's and never change the nodes another plugin sees.

In your own plugin, return the user's `macros` option as the [`macros` part](/docs/6.x/reference/kit/plugins#plugin-parts) from `setup`, such as `macros: [macroUntagged, ...(options.macros ?? [])]`. Within one `enforce` group, macros run in list order, so the user's macros run after the plugin's.

::

### Rename a schema

> [!WARNING]
> Renaming only the declaration leaves every `$ref` on the old name, so imports point at a file the plugin no longer writes. Rename the declaration and set `targetName` on every ref in one macro, and register it on the adapter, so every plugin that reads the schema sees the new name.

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

An operation without an `operationId` gets one from its method and lowercased path, so `GET /api/doc/{documentName}` generates `getApiDocDocumentname`. This macro restores the casing of the path, which gives `getApiDocDocumentName`:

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

Register it on the adapter, so every plugin uses the same names. Named enums inside an operation keep the lowercased name, because the adapter names them before macros run.

- The macro skips a path whose parameters [`pathParamsCasing`](/extensions/kubb-labs/adapter-oas/options#pathparamscasing) renamed.
- Paths such as `/fooBar` and `/foo-bar` get the same name without a warning. Kubb writes both operations to one file and numbers the second one, such as `getFooBar2`.
- The macro also rewrites an `operationId` you declared, when that equals the lowercased one.

### Use the built-in macros

`kubb/kit` exports [built-in macros](/docs/6.x/reference/kit/ast#macros) such as `macroDedupeUnion` and `macroDiscriminatorEnum`. Combine them with your own:

```typescript
pluginTs({
  macros: [macroDedupeUnion, macroDiscriminatorEnum({ propertyName: 'kind', values: ['cat', 'dog'] })],
})
```

## Swap a printer {#printers}

`printer.nodes` replaces the handler that prints one schema type, such as `date` or `object`. To change the schema itself, use a [macro](#macros).

| Plugin                 | A handler returns, as a string               |
| ---------------------- | -------------------------------------------- |
| `@kubb/plugin-ts`      | A TypeScript type                            |
| `@kubb/plugin-zod`     | A Zod expression, Zod Mini with `mini: true` |
| `@kubb/plugin-valibot` | A Valibot expression                         |
| `@kubb/plugin-faker`   | A Faker expression                           |

Inside a handler, `this.transform(node)` prints a nested node, `this.base(node)` returns the built-in output, and `this.options` holds the printer options. [Printer handlers and context](/docs/6.x/reference/kit/ast#printer-handlers-and-context) has the full context.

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

- A handler that prints a name from another file adds the import with [`this.import`](/docs/6.x/reference/kit/ast#printer-handlers-and-context).
- In `@kubb/plugin-ts`, `this.transform(node)` and `this.base(node)` return strings, so `ts.factory` cannot take their output. Build the type as a string.
- In `@kubb/plugin-zod`, `this.options.direction` is `'decode'` for response schemas and `'encode'` for request bodies and parameters. When you define the handlers in their own variable, type it as `PrinterZodNodes` so `this` has types. [Encode custom types](/extensions/kubb-labs/plugin-zod/guides/customization#encode-custom-types) shows an example.
