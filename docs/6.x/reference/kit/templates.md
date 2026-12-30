---
layout: doc
title: Templates - Write files with defineTemplate
description: defineTemplate declares a template that writes a plugin's files for each schema or operation. Covers its kinds, the TemplateContext, ctx.file, ctx.from, code, and ctx.memo.
outline:
  - 2
  - 3
order: 2
navigation:
  title: Templates
  icon: i-iconoir-code-brackets
---

# Templates

A template writes a plugin's files for each node of one kind. Define it with `defineTemplate` and return it in [`templates`](/docs/6.x/reference/kit/plugins#plugin-parts) from the plugin's `setup`.

## `defineTemplate` {#definetemplate}

```typescript [Signature]
// One overload per kind: 'Schema', 'Operation', and 'Operations'.
function defineTemplate<TOptions extends PluginType = PluginType, TElement = unknown>(
  template: TemplateOf<'Schema', TOptions, TElement>,
): TemplateOf<'Schema', TOptions, TElement>
```

`kind` picks the nodes and types the node `render` gets. To type the context, pass the plugin's type: `defineTemplate<PluginZod>({ … })`.

| `kind`         | `render` gets                                  | Runs                                | Use it for                   |
| -------------- | ---------------------------------------------- | ----------------------------------- | ---------------------------- |
| `'Schema'`     | A `SchemaNode`                                 | Once per schema the plugin keeps    | Types, validators, factories |
| `'Operation'`  | An `OperationNode`                             | Once per operation the plugin keeps | Clients, hooks, handlers     |
| `'Operations'` | An `OperationsNode` with the kept `operations` | Once, after every operation         | Index or aggregate files     |

`render` can return a value or a promise of it:

| Return                                | Result                      |
| ------------------------------------- | --------------------------- |
| [JSX](/docs/6.x/reference/jsx)        | Kit turns it into files     |
| A `FileNode`, or an `Array<FileNode>` | Kit adds it to the build    |
| `null` or `undefined`                 | Writes nothing for the node |

- Create a `FileNode` with [`ast.factory`](/docs/6.x/reference/kit/ast#factory-functions). Name it with `ctx.resolver.file({ name, extname, root: ctx.root, output: ctx.options.output })`.
- To write files directly, call `ctx.upsertFile()` and return nothing.
- Templates of one kind run in the order `setup` lists them.
- A template is a plain value, so a plugin can list another plugin's template or call its `render`.

```tsx [zodSchema.tsx]
import { defineTemplate } from 'kubb/kit'
import { File } from 'kubb/jsx'

export const zodSchema = defineTemplate({
  kind: 'Schema',
  render(node, ctx) {
    if (!node.name) return null
    return <File {...ctx.file(node)}>…</File>
  },
})
```

## `TemplateContext` {#templatecontext}

`render` gets the template context as its second argument, `ctx`. Your own [helpers](/docs/6.x/reference/kit/context#shared-helpers) can take it too.

| Field            | Type                           | Holds                                                                                      |
| ---------------- | ------------------------------ | ------------------------------------------------------------------------------------------ |
| `ctx.config`     | `Config`                       | The resolved config                                                                        |
| `ctx.root`       | `string`                       | Absolute path of the root output folder, the same for every plugin                         |
| `ctx.options`    | `TResolvedOptions`             | The node's options after `exclude`, `include`, and `override`                              |
| `ctx.plugin`     | `Plugin`                       | The current plugin                                                                         |
| `ctx.resolver`   | `Resolver`                     | The current plugin's [resolver](/docs/6.x/reference/kit/resolvers)                         |
| `ctx.printer`    | `Printer \| undefined`         | The printer from the plugin's [`printer`](/docs/6.x/reference/kit/plugins#printer) factory |
| `ctx.adapter`    | `Adapter`                      | The adapter that parsed the input                                                          |
| `ctx.meta`       | `InputMeta`                    | `title`, `version`, `baseURL`, `serverIndex`, `servers`, and the `auth` schemes            |
| `ctx.schemas`    | `ReadonlyArray<SchemaNode>`    | Every schema in the spec, in adapter order                                                 |
| `ctx.operations` | `ReadonlyArray<OperationNode>` | Every operation in the spec, in adapter order                                              |
| `ctx.plugins`    | `ReadonlyArray<Plugin>`        | Every plugin of the build, in plugin order, with its resolved options                      |
| `ctx.signal`     | `AbortSignal \| undefined`     | Stops generation at the next safe checkpoint                                               |

- In an `'Operations'` template, `ctx.options` holds the plugin's options.
- The OpenAPI adapter puts a referenced schema first in `ctx.schemas`, except in reference cycles.

Next to [`ctx.file`](#file), [`ctx.from`](#from), and [`ctx.memo`](#memo), the context has these helpers:

| Helper                                    | Signature                                                  | Does                                                              |
| ----------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------- |
| `ctx.addFile()`                           | `(...files: Array<FileNode>) => Promise<void>`             | Adds files, and skips existing ones                               |
| `ctx.upsertFile()`                        | `(...files: Array<FileNode>) => Promise<void>`             | Adds files, and merges sources and imports into existing ones     |
| `ctx.getFile()`                           | `(path: string) => FileNode \| undefined`                  | Returns the file at `path` as the build holds it now              |
| `ctx.dispatch()`                          | `({ result, pointer? }) => void`                           | Adds the files a template returned                                |
| `ctx.getPlugin()`                         | `(name: string) => Plugin \| undefined`                    | Returns a plugin by name                                          |
| `ctx.requirePlugin()`                     | `(name: string) => Plugin`                                 | Does the same, and throws if it is missing                        |
| `ctx.getResolver()`                       | `(name: string) => Resolver`                               | Returns another plugin's resolver                                 |
| `ctx.info()`, `ctx.warn()`, `ctx.error()` | `(message, options?: { code?, help?, location? }) => void` | Report a diagnostic for this plugin. Only `error` fails the build |

`ctx.error()` also takes an `Error`, and keeps the code, help, and location of a `Diagnostics.Error`.

## `ctx.file` {#file}

`ctx.file(node, options?)` returns the `<File>` props for a template's file: `baseName`, `path`, `meta`, and the `banner` and `footer` from the plugin's `output`.

::field-group

:::field{name="name" type="string"}
Another file name. The default is what the resolver's [`file.name`](/docs/6.x/reference/kit/resolvers#resolver-overrides) returns, or else `node.name` for a schema and `node.operationId` for an operation.
:::

:::field{name="extname" type="string"}
The file extension, `.ts` by default.
:::

:::field{name="plugin" type="string"}
Another plugin's file, such as types to import from: `ctx.file(node, { plugin: 'plugin-ts' }).path`. It uses that plugin's resolver, `output`, and `group`, after its `include`, `exclude`, and `override` rules. A missing plugin reports `KUBB_PLUGIN_NOT_FOUND`.
:::

::

::accordion

:::accordion-item{label="Why does a file get an Operation suffix?"}
The operation would land on a component schema's file, ignoring case. So operation `point` goes to `pointOperation.ts`, next to schema `point.ts`.

- Declarations keep their names.
- Only a plugin with a `Schema` template adds the suffix.

:::

::

## `ctx.from` {#from}

`ctx.from(source?)` wraps a plugin's resolver, so each name it returns comes with its import from that plugin's file. The [printer factory](/docs/6.x/reference/kit/plugins#printer) gets it too.

`source` is one of:

- A plugin name, such as `'plugin-ts'`.
- A name a plugin offers in [`provides`](/docs/6.x/reference/kit/plugins#provide), such as `'types'`.
- Nothing, for the current plugin.

Any other `source` fails with `KUBB_PLUGIN_NOT_FOUND`.

| Member                             | Returns                                                                     |
| ---------------------------------- | --------------------------------------------------------------------------- |
| `ctx.from(source).resolver`        | The plugin's resolver, whose name methods return a `RefName`                |
| `ctx.from(source).ref(node, name)` | A name no resolver method returns, with the import from the file for `node` |
| `ctx.from(source).options(node)`   | The [options](#from-options) the plugin writes `node` with, or `null`       |

A `RefName` is `{ name, import }`, and prints as the name.

### Which file a name comes from {#from-file}

The first argument of a resolver method picks the file to import from:

| First argument                                              | Imports from                                                          |
| ----------------------------------------------------------- | --------------------------------------------------------------------- |
| An operation node                                           | That operation's file, with the same `Operation` suffix as `ctx.file` |
| A schema node, `{ name }`, or a schema name in the document | That schema's file                                                    |
| Anything else, such as a status code                        | Nothing                                                               |
| A node the plugin's `include` or `exclude` rules leave out  | Nothing                                                               |

- The target resolver's [`file.name`](/docs/6.x/reference/kit/resolvers#resolver-overrides) decides the file.
- A result that is not an identifier gets no import.
- A schema that the current plugin leaves out itself keeps its import, since another run can write that file.
- Imports are value imports, so set `space: 'type'` on type-only names.

### Read another plugin's options {#from-options}

An [`override`](/docs/6.x/reference/plugin-options#override) of a schema also covers the schemas it references, so read a schema's options here instead of from the plugin:

```tsx [mocks.tsx]
// in render(node, ctx)
const enumOptions = ctx.from('plugin-ts').options('PetStatus')?.enum
```

- `options` takes an operation node, a schema node, or a schema name. For a `$ref`, pass `ast.ref.getName(node)`.
- It returns `null` for a name the document does not have, and for a node the plugin's `include` or `exclude` rules leave out.
- An operation is matched as you pass it, before the plugin's macros.

## `code` {#code}

`code` is a template tag that returns `{ text, imports }`:

- Placeholders take `ctx.from` names, other `code` results, strings, and numbers.
- `null`, `undefined`, and `false` print nothing, so `${cond && name}` works for a boolean `cond`.
- `code.join(parts, separator)` joins parts and keeps their imports.
- `<File>` merges imports that share a path.

Import paths are absolute. Kubb writes the imports of `ctx.from` names relative to a file that `render` returns, as JSX or as a `FileNode`. Set the written file's path as the import's `root` for:

- Any other import with an absolute path.
- Every import in a file you add with `ctx.addFile()` or `ctx.upsertFile()`.

```tsx [zodSchema.tsx]
import { ast, code } from 'kubb/kit'
import { File } from 'kubb/jsx'

// in render(node, ctx)
const source = code`export const ${node.name}Schema = z.object({}) satisfies z.ZodType<${ctx.from('plugin-ts').resolver.name(node.name)}>`

return (
  <File {...ctx.file(node)}>
    {source.imports.map((imp) => (
      <File.Import key={imp.path} names={ast.file.getNames(imp).map((item) => ({ ...item, space: 'type' }))} path={imp.path} />
    ))}
    {/* ... */}
  </File>
)
```

## `ctx.memo` {#memo}

`ctx.memo(key, compute)` runs `compute` once per `key` and build, then returns it. Every plugin shares the store:

- Prefix the key with the plugin name, such as `my-plugin:`, unless every plugin should share the value.
- Put `node.operationId` or `node.name` in the key for a value from one node.
- Use `ctx.resolver.memo(key, compute)` for a value only the plugin reads.

```typescript [memoOperation.ts]
import { ast } from 'kubb/kit'

// in render(node, ctx)
const schemas = ctx.memo(`my-plugin:schemas:${node.operationId}`, () =>
  ast.node.collect<ast.SchemaNode>(node, { depth: 'shallow', schema: (schema) => schema }),
)
```

> [!WARNING]
> The value stays in memory until the build ends. Store derived data, such as names or paths, not generated source.
