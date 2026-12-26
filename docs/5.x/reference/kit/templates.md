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

A template writes a plugin's files for each node of one kind. Define it with `defineTemplate` and register it in the plugin's `setup` with [`addTemplate`](/docs/5.x/reference/kit/plugins#setup-context). [Create a Kubb plugin](/docs/5.x/tutorials/creating-plugins) builds one step by step.

## `defineTemplate` {#definetemplate}

```typescript [Signature]
// One overload per kind: 'Schema', 'Operation', and 'Operations'.
function defineTemplate<TOptions extends PluginType = PluginType, TElement = unknown>(
  template: TemplateOf<'Schema', TOptions, TElement>,
): TemplateOf<'Schema', TOptions, TElement>
```

`kind` picks the nodes and types the node `render` gets. Type the context with the plugin, as in `defineTemplate<PluginZod>({ … })`. `ast.node.kinds.operations` equals `'Operations'`.

| `kind`         | `render` gets                                                 | Runs                                | Use it for                   |
| -------------- | ------------------------------------------------------------- | ----------------------------------- | ---------------------------- |
| `'Schema'`     | A `SchemaNode`                                                | Once per schema the plugin keeps    | Types, validators, factories |
| `'Operation'`  | An `OperationNode`                                            | Once per operation the plugin keeps | Clients, hooks, handlers     |
| `'Operations'` | An `OperationsNode`, with the kept operations in `operations` | Once, after every operation         | Index or aggregate files     |

An `Operation` template gets sent operations only: the calls a consumer makes. Set `direction` to also get [received operations](/docs/5.x/reference/kit/ast#webhooks), such as webhooks and callbacks:

```ts
defineTemplate<PluginTs>({
  kind: 'Operation',
  direction: ['send', 'receive'], // default: ['send']
  render(node, ctx) {
    // node.direction === 'receive' for a webhook or callback
  },
})
```

A received operation goes through the plugin's macros and its `include`, `exclude`, and `override` rules like any operation. It has no `path`, so a `path` rule never matches one. `ctx.file(node)` names its file after its `operationId`. The `Operations` template never lists received operations.

`render` returns `Output`: JSX, a `FileNode`, `Array<FileNode>`, `null`, `undefined`, or a promise of one of them.

- Return `null` to write nothing for a node.
- Kit stores a `FileNode` as is. Build one with [`ast.factory`](/docs/5.x/reference/kit/ast#factory-functions) and name it with `ctx.resolver.file({ name, extname, root: ctx.root, output: ctx.options.output })`.
- To write files directly, call `ctx.upsertFile()` and return nothing.
- Kit renders JSX with [`jsxRenderer`](/docs/5.x/reference/jsx), or the `renderer` from `addTemplate(template, { renderer })`.
- Templates of one kind run in the order they are added. A template is a plain value, so another plugin's template can be added or its `render` called.

```tsx [zodSchema.tsx]
import { defineTemplate } from 'kubb/kit'
import { File } from '@kubb/renderer-jsx'

export const zodSchema = defineTemplate({
  kind: 'Schema',
  render(node, ctx) {
    if (!node.name) return null
    return <File {...ctx.file(node)}>…</File>
  },
})
```

## `TemplateContext` {#templatecontext}

In `render`, `this`, `ctx`, and `useKubb()` are the same template context, as [Context](/docs/5.x/reference/kit/context#where-code-runs) explains. Setup-only composables such as `addTemplate` report `KUBB_NO_CONTEXT` there.

| Field            | Type                           | Holds                                                                                                                       |
| ---------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `ctx.config`     | `Config`                       | The resolved config.                                                                                                        |
| `ctx.root`       | `string`                       | Absolute path of the root output folder, the same for every plugin.                                                         |
| `ctx.options`    | `TResolvedOptions`             | The node's options after `exclude`, `include`, and `override`. In `operations()`, the plugin's options.                     |
| `ctx.plugin`     | `Plugin`                       | The current plugin.                                                                                                         |
| `ctx.resolver`   | `Resolver`                     | The current plugin's [resolver](/docs/5.x/reference/kit/resolvers).                                                         |
| `ctx.printer`    | `Printer \| undefined`         | The printer from the plugin's [`setPrinter`](/docs/5.x/reference/kit/plugins#printer) factory, or `undefined` without one.  |
| `ctx.adapter`    | `Adapter`                      | The adapter that parsed the input.                                                                                          |
| `ctx.meta`       | `InputMeta`                    | Document metadata: `title`, `version`, `baseURL`, `serverIndex`, `servers`, and the `auth` schemes.                         |
| `ctx.schemas`    | `ReadonlyArray<SchemaNode>`    | Every schema in the spec, in adapter order. The OpenAPI adapter puts a referenced schema first, except in reference cycles. |
| `ctx.operations` | `ReadonlyArray<OperationNode>` | Every operation in the spec, in adapter order.                                                                              |
| `ctx.webhooks`   | `ReadonlyArray<OperationNode>` | Every received operation in the spec: the webhooks first, then each operation's callbacks.                                  |
| `ctx.hooks`      | `Hookable<KubbHooks>`          | The build's [hook](/docs/5.x/reference/kit/hooks) emitter.                                                                  |
| `ctx.signal`     | `AbortSignal \| undefined`     | Stops generation at the next safe checkpoint.                                                                               |

| Helper                                                              | Signature                                                  | Does                                                                                                                                                          |
| ------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ctx.addFile()`, `ctx.upsertFile()`                                 | `(...files: Array<FileNode>) => Promise<void>`             | Add files. `addFile` skips existing ones, and `upsertFile` merges their sources and imports into them.                                                        |
| `ctx.getFile()`                                                     | `(path: string) => FileNode \| undefined`                  | The file at `path` as the build holds it now.                                                                                                                 |
| `ctx.dispatch()`                                                    | `({ result, renderer?, pointer? }) => Promise<void>`       | Adds a template result: files as they are, or elements through `renderer`.                                                                                    |
| `ctx.getPlugin()`                                                   | `(name: string) => Plugin \| undefined`                    | A plugin by name.                                                                                                                                             |
| `ctx.requirePlugin()`                                               | `(name: string) => Plugin`                                 | A plugin by name. Throws if it is missing.                                                                                                                    |
| `ctx.getResolver()`                                                 | `(name: string) => Resolver`                               | Another plugin's resolver.                                                                                                                                    |
| [`ctx.file()`](#file), [`ctx.from()`](#from), [`ctx.memo()`](#memo) | `(node, options?)`, `(source?)`, `(key, compute)`          | The node's `<File>` props, a resolver whose names carry imports, and a build-wide cache.                                                                      |
| `ctx.info()`, `ctx.warn()`, `ctx.error()`                           | `(message, options?: { code?, help?, location? }) => void` | Report a diagnostic for this plugin. Only `error` fails the build. `error` also takes an `Error`, and keeps a `Diagnostics.Error`'s code, help, and location. |

`file`, `from`, and `memo` are also composables from `kubb/kit`: `file(node)` equals `ctx.file(node)`.

## `file` {#file}

`file(node, options?)` returns the `<File>` props for a template's file: `baseName`, `path`, `meta`, and the `banner` and `footer` from the plugin's `output`.

| Option    | Effect                                                                                                                                                                                                                                                           |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`    | Another file name. By default a schema's file is named after `node.name` and an operation's after `node.operationId`, unless the resolver's [`file.name`](/docs/5.x/reference/kit/resolvers#resolver-overrides) returns one.                                     |
| `extname` | An extension other than `.ts`.                                                                                                                                                                                                                                   |
| `plugin`  | Another plugin's file, such as the types to import from: `file(node, { plugin: 'plugin-ts' }).path`. Uses that plugin's resolver, `output`, and `group`, after its `include`, `exclude`, and `override` rules. A missing plugin reports `KUBB_PLUGIN_NOT_FOUND`. |

- An operation file that would land on a component schema's file, ignoring case, gets an `Operation` suffix: operation `point` goes to `pointOperation.ts`, next to schema `point.ts`. Declarations keep their names. Only a plugin with a `Schema` template adds the suffix.
- Outside a template or a printer factory, `file()` reports `KUBB_NO_CONTEXT`.

## `from` and `code` {#from}

`from(source?)` wraps a plugin's resolver, so each name it returns comes with its import from that plugin's file.

`source` is one of:

- A plugin name, such as `'plugin-ts'`.
- A name a plugin offers with [`provide`](/docs/5.x/reference/kit/plugins#provide), such as `'types'`.
- Nothing, for the current plugin. `ctx.from()` is then typed with its resolver.

Any other `source` fails with `KUBB_PLUGIN_NOT_FOUND`.

| Member                         | Returns                                                                                                    |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `from(source).resolver`        | The plugin's resolver, whose name methods return a `RefName`, `{ name, import }`, that prints as the name. |
| `from(source).ref(node, name)` | `name` with the import from the plugin's file for `node`, for a name no resolver method returns.           |

The first argument of a resolver method picks the file to import from:

- An operation node: that operation's file, with the same `Operation` suffix as `file`.
- A schema node, `{ name }`, or a schema name in the document: that schema's file.
- Anything else, such as a status code: no import. A result that is not an identifier, or a node the plugin's `include` or `exclude` rules leave out, also gets none.

The target resolver's [`file.name`](/docs/5.x/reference/kit/resolvers#resolver-overrides) decides the file. Imports are value imports, so set `space: 'type'` on type-only names.

`code` is a template tag that returns `{ text, imports }`:

- Placeholders take `from` names, other `code` results, strings, and numbers. `null`, `undefined`, and `false` print nothing, so `${cond && name}` works for a boolean `cond`.
- `code.join(parts, separator)` joins parts and keeps their imports.
- Imports come in order of use, and `<File>` merges those that share a path. Their paths are absolute, so pass the written file's path as `root` to make them relative.

```tsx [zodSchema.tsx]
import { ast, code, file, from } from 'kubb/kit'
import { File } from '@kubb/renderer-jsx'

// in render(node)
const target = file(node)
const source = code`export const ${node.name}Schema = z.object({}) satisfies z.ZodType<${from('plugin-ts').resolver.name(node.name)}>`

return (
  <File {...target}>
    {source.imports.map((imp) => (
      <File.Import key={imp.path} names={ast.file.getNames(imp).map((item) => ({ ...item, space: 'type' }))} path={imp.path} root={target.path} />
    ))}
    {/* ... */}
  </File>
)
```

## `memo` {#memo}

`memo(key, compute)` runs `compute` once per `key` and build, then returns it. Every plugin shares the store:

- Prefix the key with the plugin name, such as `my-plugin:`, unless every plugin should share the value.
- Put `node.operationId` or `node.name` in the key for a value from one node.
- Use `ctx.resolver.memo(key, compute)` for a value only the plugin reads.

```typescript [memoOperation.ts]
import { ast, memo } from 'kubb/kit'

// in render(node)
const schemas = memo(`my-plugin:schemas:${node.operationId}`, () => ast.node.collect<ast.SchemaNode>(node, { depth: 'shallow', schema: (schema) => schema }))
```

> [!WARNING]
> The value stays in memory until the build ends. Store derived data, such as names or paths, not generated source.
