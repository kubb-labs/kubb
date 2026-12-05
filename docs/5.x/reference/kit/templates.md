---
layout: doc
title: Templates - Write files with defineTemplate
description: defineTemplate declares a template that writes a plugin's files for each schema or operation. Covers its kinds, the TemplateContext, file, from, code, and memo.
outline:
  - 2
  - 3
order: 2
navigation:
  title: Templates
  icon: i-iconoir-code-brackets
---

# Templates

A template writes a plugin's files for each node of one kind. Define it with `defineTemplate` and register it in the plugin's `setup` with [`addTemplate`](/docs/5.x/reference/kit/plugins#setup-context).

```tsx [zodSchema.tsx]
import { addTemplate, defineExtension, defineTemplate } from 'kubb/kit'
import { File } from '@kubb/renderer-jsx'

export const zodSchema = defineTemplate({
  kind: 'Schema',
  render(node, ctx) {
    if (!node.name) return null
    return <File {...ctx.file(node)}>…</File>
  },
})

export const pluginZod = defineExtension({
  kind: 'plugin',
  meta: { name: 'plugin-zod' },
  setup(options) {
    addTemplate(zodSchema)
    return options
  },
})
```

## `defineTemplate` {#definetemplate}

`defineTemplate` takes two required fields: `kind` picks the nodes, and `render(node, ctx) => Output` returns the files for one node, or for every operation with `'Operations'`.

| `kind`         | `render` gets                                                 | Runs                                | Use it for                   |
| -------------- | ------------------------------------------------------------- | ----------------------------------- | ---------------------------- |
| `'Schema'`     | A `SchemaNode`                                                | Once per schema the plugin keeps    | Types, validators, factories |
| `'Operation'`  | An `OperationNode`                                            | Once per operation the plugin keeps | Clients, hooks, handlers     |
| `'Operations'` | An `OperationsNode`, with the kept operations in `operations` | Once, after every operation         | Index or aggregate files     |

`kind` types the node, so `render` needs no annotation. Type the context with the plugin: `defineTemplate<PluginZod>({ … })`. `kind: ast.node.kinds.operations` works the same as `kind: 'Operations'`.

`Output` is JSX, a `FileNode`, `Array<FileNode>`, `null`, `undefined`, or a promise of one of them. Kit stores a `FileNode` as is. To write files directly, call `ctx.upsertFile()` and return nothing.

- Kit renders JSX with [`jsxRenderer`](/docs/5.x/reference/jsx). Pass another renderer with `addTemplate(template, { renderer })`.
- Templates of one kind run in the order they are added.
- A template is a plain value. Pass another plugin's template to `addTemplate`, or call its `render` from a template.

### Skipping nodes {#skipping-nodes}

Return `null` from `render` to write nothing for a node:

```typescript [getOperation.ts]
import { ast, defineTemplate } from 'kubb/kit'

export const getOperation = defineTemplate({
  kind: 'Operation',
  render(node, ctx) {
    if (!ast.http.isOperation(node) || node.method !== 'GET') return null
    // node is a GET operation here
    return null
  },
})
```

### Writing `FileNode`s {#filenodes}

A template can return `FileNode`s from [`ast.factory`](/docs/5.x/reference/kit/ast#factory-functions) instead of JSX:

```typescript [operationFile.ts]
import { ast, defineTemplate } from 'kubb/kit'

export const operationFile = defineTemplate({
  kind: 'Operation',
  render(node, ctx) {
    const file = ctx.resolver.file({
      name: node.operationId,
      extname: '.ts',
      root: ctx.root,
      output: { path: 'operations', mode: 'directory' },
    })

    return [
      ast.factory.createFile({
        baseName: file.baseName,
        path: file.path,
        sources: [
          ast.factory.createSource({
            nodes: [ast.factory.createText(`export const op = '${node.operationId}'`)],
          }),
        ],
      }),
    ]
  },
})
```

It writes `operations/<operationId>.ts` in the output folder. For a plugin with an `output` option, pass `ctx.options.output` instead of a fixed value.

### `TemplateContext` {#templatecontext}

Kit runs `render` through [`withContext`](/docs/5.x/reference/kit/context#withcontext), so `this`, `ctx`, and `useKubb()` are the same template context. In an arrow function `render`, use `ctx` instead of `this`. Composables such as `useConfig()` and `memo()` work there. Setup-only composables such as `addTemplate` report `KUBB_NO_CONTEXT`.

| Field            | Type                           | Holds                                                                                                                       |
| ---------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `ctx.config`     | `Config`                       | The resolved Kubb config.                                                                                                   |
| `ctx.root`       | `string`                       | Absolute path of the root output folder, the same for every plugin.                                                         |
| `ctx.options`    | `TResolvedOptions`             | The node's options after `exclude`, `include`, and `override`. In `operations()`, the plugin's options.                     |
| `ctx.plugin`     | `Plugin`                       | The current plugin.                                                                                                         |
| `ctx.resolver`   | `Resolver`                     | The current plugin's [resolver](/docs/5.x/reference/kit/resolvers).                                                         |
| `ctx.printer`    | `Printer \| undefined`         | The printer from the plugin's [`setPrinter`](/docs/5.x/reference/kit/plugins#printer) factory, or `undefined` without one.  |
| `ctx.adapter`    | `Adapter`                      | The adapter that parsed the input.                                                                                          |
| `ctx.meta`       | `InputMeta`                    | Document metadata: `title`, `version`, `baseURL`, `serverIndex`, `servers`, and the `auth` schemes.                         |
| `ctx.schemas`    | `ReadonlyArray<SchemaNode>`    | Every schema in the spec, in adapter order. The OpenAPI adapter puts a referenced schema first, except in reference cycles. |
| `ctx.operations` | `ReadonlyArray<OperationNode>` | Every operation in the spec, in adapter order.                                                                              |
| `ctx.hooks`      | `Hookable<KubbHooks>`          | The build's [hook](/docs/5.x/reference/kit/hooks) emitter.                                                                  |
| `ctx.signal`     | `AbortSignal \| undefined`     | Stops generation at the next safe checkpoint.                                                                               |

`ctx` also has these helpers:

| Helper                | Signature                                                                 | Does                                                                                                 |
| --------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `ctx.addFile()`       | `(...files: Array<FileNode>) => Promise<void>`                            | Adds files, skipping any that already exist.                                                         |
| `ctx.upsertFile()`    | `(...files: Array<FileNode>) => Promise<void>`                            | Adds files, or merges their sources and imports into an existing file.                               |
| `ctx.getFile()`       | `(path: string) => FileNode \| undefined`                                 | Returns the file at `path` as the build holds it now, such as one an earlier plugin wrote.           |
| `ctx.dispatch()`      | `({ result, renderer?, pointer? }) => Promise<void>`                      | Adds a template result: files as they are, or elements through `renderer`.                           |
| `ctx.getPlugin()`     | `(name: string) => Plugin \| undefined`                                   | Returns a plugin by name.                                                                            |
| `ctx.requirePlugin()` | `(name: string) => Plugin`                                                | Returns a plugin by name, or throws.                                                                 |
| `ctx.getResolver()`   | `(name: string) => Resolver`                                              | Returns another plugin's resolver.                                                                   |
| `ctx.file()`          | `(node, options?) => FileTarget`                                          | Returns the `<File>` props for a node's file. See [`file`](#file).                                   |
| `ctx.from()`          | `(source?) => From`                                                       | Returns a plugin's resolver whose names carry their imports. See [`from`](#from).                    |
| `ctx.memo()`          | `(key: string, compute: () => T) => T`                                    | Caches a value for the whole build. See [`memo`](#memo).                                             |
| `ctx.info()`          | `(message: string, options?: { code?, help?, location? }) => void`        | Reports an `info` diagnostic for this plugin.                                                        |
| `ctx.warn()`          | `(message: string, options?: { code?, help?, location? }) => void`        | Reports a `warning`, which does not fail the build.                                                  |
| `ctx.error()`         | `(error: string \| Error, options?: { code?, help?, location? }) => void` | Reports an `error`, which fails the build. A `Diagnostics.Error` keeps its code, help, and location. |

### Naming files with `file` {#file}

`file(node, options?)` returns the `<File>` props for a template's file: `baseName`, `path`, `meta`, and the `banner` and `footer` from the plugin's `output`. Spread it onto `<File>`. As a composable, it reads the current template context, so `ctx.file(node)` and `this.file(node)` do the same.

- A schema's file is named after `node.name`, and an operation's after `node.operationId`, unless the resolver's [`file.name`](/docs/5.x/reference/kit/resolvers#resolver-overrides) returns a name. Pass `name` to choose another name, and `extname` for an extension other than `.ts`.
- An operation file that would land on a component schema's file, ignoring case, gets an `Operation` suffix: operation `point` goes to `pointOperation.ts`, next to schema `point.ts`. Declarations keep their names. Only a plugin with a `Schema` template adds the suffix.
- Pass `plugin` to get another plugin's file, such as the types to import. `file` then uses that plugin's resolver, `output`, and `group`, after its `include`, `exclude`, and `override` rules. A missing plugin reports `KUBB_PLUGIN_NOT_FOUND`.
- Outside a template or a printer factory, `file()` reports `KUBB_NO_CONTEXT`.

```tsx [zodOperation.tsx]
import { defineTemplate, file } from 'kubb/kit'
import { File } from '@kubb/renderer-jsx'

export const zodOperation = defineTemplate({
  kind: 'Operation',
  render(node) {
    const types = file(node, { plugin: 'plugin-ts' })

    return (
      <File {...file(node)}>
        <File.Import names={[{ name: 'Pet' }]} path={types.path} />
      </File>
    )
  },
})
```

### Importing names with `from` and `code` {#from}

`from(source?)` wraps a plugin's resolver, so each name it returns comes with its import from that plugin's file. Call it as `from(source)`, `ctx.from(source)`, or `this.from(source)`. `source` is one of:

- A plugin name, such as `'plugin-ts'`.
- A name a plugin offers with [`provide`](/docs/5.x/reference/kit/plugins#provide), such as `'types'`.
- Nothing, for the current plugin. `ctx.from()` is then typed with that plugin's resolver.

Any other `source` fails with `KUBB_PLUGIN_NOT_FOUND`.

| Member                         | Returns                                                                                                                                   |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `from(source).resolver`        | The plugin's resolver. Each method that returns a name returns a `RefName`, `{ name, import }`, which prints as the name.                 |
| `from(source).ref(node, name)` | `name` with the import from the plugin's file for `node`. Use it for a name no resolver method returns, such as one from a shared helper. |

The first argument of a resolver method picks the file to import from:

- An operation node: the plugin's file for that operation, with the same `Operation` suffix as `file`.
- A schema node, `{ name }`, or a schema name: the plugin's file for that schema. The schema must be in the document.
- Anything else, such as a status code: no import.

A name also gets no import when the result is not an identifier, such as a description, or when the plugin's `include` or `exclude` rules leave the node out. The target resolver's [`file.name`](/docs/5.x/reference/kit/resolvers#resolver-overrides) decides the file, so callers pass only the node.

Imports are value imports. Set `space: 'type'` on names used only as types.

`code` is a template tag that returns `{ text, imports }`:

- Its placeholders (`${…}`) take names from `from`, other `code` results, strings, and numbers.
- `null`, `undefined`, and `false` print nothing, so `${cond && name}` works when `cond` is a boolean.
- `code.join(parts, separator)` joins several parts and keeps their imports.
- The imports come in the order of use. `<File>` merges the ones that share a path.

Import paths are absolute. Pass the path of the file being written as `root` to make each import path relative to it:

```tsx [zodSchema.tsx]
import { ast, code, defineTemplate, file, from } from 'kubb/kit'
import { Code, File } from '@kubb/renderer-jsx'

export const zodSchema = defineTemplate({
  kind: 'Schema',
  render(node) {
    if (!node.name) return null
    const target = file(node)
    const types = from('plugin-ts').resolver
    const source = code`export const ${node.name}Schema = z.object({}) satisfies z.ZodType<${types.name(node.name)}>`

    return (
      <File {...target}>
        <File.Import names={[{ name: 'z', space: 'value' }]} path="zod" />
        {source.imports.map((imp) => (
          <File.Import key={imp.path} names={ast.file.getNames(imp).map((item) => ({ ...item, space: 'type' }))} path={imp.path} root={target.path} />
        ))}
        <Code name={`${node.name}Schema`} export>
          {source.text}
        </Code>
      </File>
    )
  },
})
```

### Caching with `memo` {#memo}

`memo(key, compute)` runs `compute` once per `key` and build, then returns the stored value. `ctx.memo(key, compute)` and `this.memo(key, compute)` do the same. Every plugin shares the store, so:

- Prefix the key with the plugin name, such as `my-plugin:`, unless every plugin should share the value.
- Put the node in the key for a value from one node: `node.operationId` or `node.name`.
- Use `ctx.resolver.memo(key, compute)` for a value only the plugin itself reads.

```typescript [memoOperation.ts]
import { ast, defineTemplate, memo } from 'kubb/kit'

export const memoOperation = defineTemplate({
  kind: 'Operation',
  render(node) {
    // One entry per operation, reused by other templates that ask for the same key.
    const schemas = memo(`my-plugin:schemas:${node.operationId}`, () =>
      ast.node.collect<ast.SchemaNode>(node, { depth: 'shallow', schema: (schema) => schema }),
    )

    return
  },
})
```

> [!WARNING]
> The value stays in memory until the build ends. Store derived data, such as names or paths, not generated source.
