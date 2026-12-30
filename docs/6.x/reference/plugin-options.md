---
layout: doc
title: Shared plugin options - Output, filters, and resolvers
description: The output, group, include, exclude, override, resolver, and macros options of every Kubb plugin that writes files, with types and defaults.
outline:
  - 2
  - 3
order: 2
navigation:
  title: Shared plugin options
  icon: i-iconoir-settings
---

# Shared plugin options

Every plugin that writes files takes these options, and its options page lists only its defaults for them. `@kubb/plugin-barrel` takes none and reads [`output.barrel`](#output-barrel). `@kubb/plugin-redoc` takes only `output.path`.

## output {#output}

::field-group

:::field{type="Output"}
Where and how the plugin writes files, such as `output: { path: 'models', barrel: { type: 'named' }, banner: '/* eslint-disable */' }`. Default: set by each plugin, such as `{ path: 'types', barrel: { type: 'named' } }` on `@kubb/plugin-ts`.
:::

:::field{name="output.path" type="string" required}
The plugin's folder or file, resolved inside the root `output.path`. Default: set by each plugin.
:::

:::field{name="output.mode" type="'directory' | 'file'"}
How the plugin lays out its files. Default: `'file'` when `output.path` has an extension, `'directory'` otherwise, so set `'directory'` only for a folder name with a dot, such as `'clients.v2'`.
:::

:::field{name="output.footer" type="string | ((meta: BannerMeta) => string)"}
Text at the bottom of the same files as [`output.banner`](#output-banner), with the same values. Pair `banner: '/* eslint-disable */'` with `footer: '/* eslint-enable */'` to scope a lint disable to each file. Default: none.
:::

::

### output.mode {#output-mode}

::field-group

:::field{name="'directory'"}
One file per operation or schema under `output.path`, which [`group`](#group) can split into subfolders.
:::

:::field{name="'file'"}
Everything in one file, so `output.path` needs an extension, such as `'types.ts'`.
:::

::

> [!WARNING]
> A passed `output` replaces the plugin default whole. Repeat `barrel` in it, or the plugin falls back to the root `output.barrel`, which defaults to `false`.

### output.barrel {#output-barrel}

::field-group

:::field{type="{ type: 'all' | 'named', nested?: boolean, namespace?: boolean } | false"}
How the plugin's `index.ts` files re-export its output. Default: `{ type: 'named' }` in the plugin's default `output`.
:::

::

::barrel-tree
::

::field-group

:::field{name="'named'"}
Re-exports each symbol by name, for explicit imports and tree-shaking.
:::

:::field{name="'all'"}
Re-exports every file with `export *`.
:::

:::field{name="false"}
Writes no barrel for this plugin and leaves its files out of the root barrel.
:::

::

See [`@kubb/plugin-barrel` options](/extensions/kubb-labs/plugin-barrel/options) for `nested` and `namespace`, and [Barrel rules](/extensions/kubb-labs/plugin-barrel/guides/barrel-rules) for the fallback to the root `output.barrel`.

### output.banner {#output-banner}

::field-group

:::field{type="string | ((meta: BannerMeta) => string)"}
Text at the top of every file the plugin generates, its barrels included, such as a license header or `'use server'`. The root barrel and the runtime files in `.kubb/` do not get it. A function returns each file's banner, or `''` for none. Default: the root [`output.defaultBanner`](/docs/6.x/reference/configuration#outputdefaultbanner).
:::

::

`BannerMeta` has these fields:

| Field                                        | Value                                          |
| -------------------------------------------- | ---------------------------------------------- |
| `title`, `description`, `version`, `baseURL` | The values from the spec. Not set on a barrel. |
| `filePath`                                   | The full output path                           |
| `baseName`                                   | The file name, such as `pet.ts`                |
| `isBarrel`                                   | `true` for an `index.ts` barrel                |

```typescript
banner: (meta) => (meta.isBarrel ? '' : "'use server'")
```

## group {#group}

::field-group

:::field{type="{ type: 'tag' | 'path', name?: (context: { group: string }) => string }"}
Puts each operation's files in a `{output.path}/{groupName}/` subfolder, such as `src/gen/clients/pet/` for `group: { type: 'tag' }` on `@kubb/plugin-axios`. Schema files are not grouped. Default: no grouping.
:::

:::field{name="group.type" type="'tag' | 'path'" required}
What sets each operation's group.
:::

:::field{name="group.name" type="(context: { group: string }) => string"}
Turns the group value into the folder name. Default: the tag or the first path segment in camelCase, so `pet store` becomes `petStore`.

- For `'tag'`, `group` is the tag as the spec writes it. ``({ group }) => `${group}Api` `` writes `petApi/`.
- For `'path'`, `group` is the full URL path, such as `/pet/{petId}`. ``({ group }) => `${group.split('/')[1]}Api` `` writes `petApi/`.
- With the `sdk` option of a client plugin, the class file of each tag takes the folder name too, such as `petApi/petApi.ts`.
:::

::

### group.type {#group-type}

::field-group

:::field{name="'tag'"}
The operation's first tag, or `default` without tags. See [Group folders](#group-folders) for OpenAPI 3.2 `parent` tags.
:::

:::field{name="'path'"}
The first URL path segment, such as `pet` for `/pet/{petId}`.
:::

::

::grouping-diagram
::

> [!IMPORTANT]
> `group` needs [directory output](#output-mode), or the build stops with [`KUBB_INVALID_PLUGIN_OPTIONS`](/docs/6.x/reference/diagnostics#kubb-invalid-plugin-options).

## include {#include}

::field-group

:::field{type="Array<Filter>"}
Generates only the operations and schemas that match an entry, such as `include: [{ type: 'tag', pattern: 'pet' }]`. Default: everything.
:::

::

### How filters match

`include`, [`exclude`](#exclude), and [`override`](#override) entries share one shape: a `type`, and usually a `pattern`. Every type except `schemaName` matches operations.

| `type`        | Tests `pattern` against                                                                      |
| ------------- | -------------------------------------------------------------------------------------------- |
| `tag`         | Each operation tag                                                                           |
| `operationId` | The `operationId`                                                                            |
| `path`        | The full URL path, such as `/pet/{petId}`                                                    |
| `method`      | The HTTP method, ignoring case                                                               |
| `contentType` | Each request body content type                                                               |
| `schemaName`  | The `#/components/schemas` name                                                              |
| `extension`   | No pattern. Matches an `x-*` `key` on the operation, and `value` by strict equality when set |

> [!WARNING]
> A string `pattern` becomes `new RegExp(pattern)`, so `'pet'` also matches `'petType'`. Write `'^pet$'` for an exact match. An invalid regular expression, such as `'('`, fails the run with [`KUBB_INVALID_PLUGIN_OPTIONS`](/docs/6.x/reference/diagnostics#kubb-invalid-plugin-options) before generation.

`exclude` wins over `include`, and the first matching `override` entry merges its `options` over the plugin options. A `schemaName` entry also affects the schemas the matched ones reference, as [Filters](#filters) lists.

```typescript [Type definition]
export type Filter =
  | { type: 'tag' | 'operationId' | 'path' | 'contentType' | 'schemaName'; pattern: string | RegExp }
  | { type: 'method'; pattern: HttpMethod | RegExp }
  | { type: 'extension'; key: `x-${string}`; value?: unknown }
```

## exclude {#exclude}

::field-group

:::field{type="Array<Filter>"}
Skips every operation or schema that matches an [entry](#how-filters-match), such as `{ type: 'extension', key: 'x-internal', value: true }`. Default: `[]`.
:::

::

## override {#override}

::field-group

:::field{type="Array<Override>"}
Gives matching operations or schemas other plugin options. Entries match as in [How filters match](#how-filters-match), and only the first match applies. Default: `[]`.
:::

::

> [!WARNING]
> `options` merges shallowly over the plugin options, so an object option such as `enum` replaces the plugin's value whole. Give it every field.

```typescript [kubb.config.ts]
import { pluginAxios } from '@kubb/plugin-axios'

pluginAxios({
  override: [{ type: 'tag', pattern: 'admin', options: { output: { path: 'admin' } } }],
})
```

`Override` is `Filter & { options }`:

- `options` takes the plugin options that can differ per operation or schema, such as `output` and `group`.
- `include`, `exclude`, `resolver`, and `macros` apply to the whole plugin, so they do nothing in `options`.
- An `output` without `mode` gets its mode from `output.path`.

## resolver {#resolver}

::field-group

:::field{type="ResolverInput<Resolver>"}
Changes how the plugin names generated files and symbols. Pass a patch or a full resolver. To combine several, merge them with [`Resolver.merge`](/docs/6.x/reference/kit/resolvers#resolver-merge), such as `Resolver.merge(resolverTs, patchA, patchB)`. Omitted members keep the plugin's behavior. Default: the plugin's resolver.
:::

::

Every resolver has these members, and a plugin's options page lists its own, such as `param` on `@kubb/plugin-ts`. In a method, `this` is the full resolver, so `this.default.name(name)` reuses the built-in casing. See [Resolvers](/docs/6.x/how-to/customize#resolvers) for how a patch layers over the default.

```typescript [Shared members]
type ResolverPatch = {
  name?(name: string): string // the identifier for a name
  file?: {
    name?(node: SchemaNode | OperationNode, exportName?: string): string | undefined // the file name before casing, undefined keeps the default
    baseName?(params: { name: string; extname: string }): string // the file name, extension included
    path?(params: { baseName: string; output: Output }): string // the full path, resolved against the root output.path, which skips the plugin's output.path and group
  }
}
```

## macros {#macros}

::field-group

:::field{type="Array<Macro>"}
Rewrite AST nodes before the plugin prints them, without forking its templates. Default: `[]`.
:::

::

- Macros run in order, each on the previous output, after the [adapter's `macros`](/extensions/kubb-labs/adapter-oas/options#macros). A macro with `enforce: 'pre'` runs before the others, and one with `enforce: 'post'` runs after them.
- `@kubb/plugin-fetch`, `@kubb/plugin-axios`, `@kubb/plugin-ky`, and `@kubb/plugin-client` run their built-in macros first.
- Filters match the rewritten node, so `include` can keep operations a macro tagged.

See [Macros](/docs/6.x/how-to/customize#macros) for a walkthrough, and [`ast.macro`](/docs/6.x/reference/kit/ast#macros) for callbacks and built-in macros.

## Less common cases {#less-common-cases}

### Filters {#filters}

Schemas follow these rules when filters mix operation and `schemaName` entries:

- Only `schemaName` entries filter schemas by name.
- A `schemaName` entry in `include` also keeps every schema the matched schemas reference, directly or indirectly, so the imports resolve.
- A `schemaName` entry in `exclude` also drops the schemas only the excluded schemas reference. A file that uses an excluded schema still imports it, so exclude what uses it too.
- A `schemaName` entry in `override` also applies to the schemas the matched schemas reference, unless they match an `override` entry themselves.
- An `include` with operation entries and no `schemaName` entry keeps only the schemas those operations use.
- An `include` with operation and `schemaName` entries keeps only the schemas the `schemaName` entries keep. Add an entry for each schema the operations use, or their imports do not resolve.
- An `include` with only `schemaName` entries generates no operations.

### Group folders {#group-folders}

The resolver's `groupDir(group, value)` picks each file's folder. See [Built-in members](/docs/6.x/reference/kit/resolvers#auto-injected-resolver-defaults).

| Group                 | Folder                                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------ |
| A custom `group.name` | What `group.name` returns. It wins over `type`.                                                  |
| `type: 'tag'`         | The camelCased tag, inside the folders of its OpenAPI 3.2 `parent` tags, such as `animals/cats/` |
| `type: 'path'`        | The first path segment in camelCase                                                              |
