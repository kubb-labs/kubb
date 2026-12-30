---
layout: doc
title: Barrel files - output.barrel options and rules
description: The output.barrel option of Kubb, with type, nested, and namespace, and the rules for which barrel each plugin gets and what an index.ts re-exports.
outline:
  - 2
  - 3
order: 3
navigation:
  title: Barrel files
  icon: i-iconoir-folder
---

# Barrel files

A barrel is an `index.ts` that re-exports a folder. Kubb writes barrels itself, from `output.barrel` on `defineConfig` and on each plugin. No plugin is needed.

`output.barrel` on `defineConfig` sets the root barrel and the default every plugin inherits. On a plugin, it overrides that plugin's barrels.

## Options

| Option                                             | Purpose                                                         | Default                                                         |
| -------------------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------- |
| [`output.barrel`](#outputbarrel) on `defineConfig` | Root barrel, and the value plugins inherit.                     | `false`                                                         |
| [`output.barrel`](#outputbarrel) on a plugin       | That plugin's barrels.                                          | `{ type: 'named' }` in each generator plugin's default `output` |
| ↳ [`output.barrel.type`](#type)                    | Named exports or a wildcard export.                             | Required when `output.barrel` is an object                      |
| ↳ [`output.barrel.nested`](#nested)                | Re-export subfolder barrels instead of leaf files. Plugin only. | `false`                                                         |
| ↳ [`output.barrel.namespace`](#namespace)          | Add a named namespace per subfolder. Plugin only.               | `false`                                                         |

## output.barrel

Kubb writes an `index.ts` in every folder of a plugin's output, and a root barrel when `output.barrel` is set on `defineConfig`. For two plugins that write to `models` and `clients`:

```tree
src/gen/
├── index.ts              root barrel
├── models
│   ├── index.ts          plugin barrel
│   ├── Pet.ts
│   └── User.ts
└── clients
    ├── index.ts          plugin barrel
    ├── pet
    │   ├── index.ts
    │   └── getPetById.ts
    └── store
        ├── index.ts
        └── getInventory.ts
```

|          |                                                                              |
| -------- | ---------------------------------------------------------------------------- |
| Type     | `{ type: 'all' \| 'named', nested?: boolean, namespace?: boolean } \| false` |
| Required | `false`                                                                      |
| Default  | `false`                                                                      |

- The root `output.barrel` accepts only `type` and is always flat.
- A plugin without its own `output.barrel` uses the root `type`.
- `false` on a plugin writes no barrel for it and leaves its files out of the root barrel.

> [!WARNING]
> Passing your own `output` to a plugin, as in `pluginTs({ output: { path: 'types' } })`, replaces its default `{ type: 'named' }`. With the root `output.barrel` at `false`, that plugin then gets no barrels.

See [Barrel rules](#which-barrel-setting-applies).

## type

Export style of the barrel files.

|          |                                          |
| -------- | ---------------------------------------- |
| Type     | `'all' \| 'named'`                       |
| Required | `true` when `output.barrel` is an object |

::field-group

:::field{name="'named'"}
Re-exports each symbol by name, with values and types in separate statements, which suits tree-shaking and explicit imports.
:::

:::field{name="'all'"}
Writes `export *` per file, a smaller barrel.
:::

::

For a plugin output with `post.ts`, `types/User.ts`, and `user.ts`:

::code-group

```typescript ['named']
// src/gen/api/index.ts
export { getPost } from './post'
export type { Post } from './post'
export type { User } from './types/User'
export { getUser } from './user'
```

```typescript ['all']
// src/gen/api/index.ts
export * from './post'
export * from './types/User'
export * from './user'
```

::

## nested

Changes what each barrel references. Kubb writes a barrel in every folder either way. Works on a plugin's `output.barrel` only.

|          |           |
| -------- | --------- |
| Type     | `boolean` |
| Required | `false`   |
| Default  | `false`   |

| Value             | The plugin's top barrel re-exports                 | Import from    |
| ----------------- | -------------------------------------------------- | -------------- |
| `false` (default) | Every leaf file below it                           | The top folder |
| `true`            | Its own files and the `index.ts` of each subfolder | Any depth      |

::code-group

```typescript [nested: false]
// src/gen/api/index.ts
export * from './post'
export * from './types/User'
export * from './user'

// src/gen/api/types/index.ts
export * from './User'
```

```typescript [nested: true]
// src/gen/api/index.ts
export * from './post'
export * from './types/index'
export * from './user'

// src/gen/api/types/index.ts
export * from './User'
```

::

## namespace

Exposes each immediate subfolder as a named namespace, such as `PetService`, next to its standalone exports.

|          |           |
| -------- | --------- |
| Type     | `boolean` |
| Required | `false`   |
| Default  | `false`   |

- Works on a plugin's `output.barrel` only, and turns on nested barrels even when `nested` is unset or `false`.
- Needs the plugin's own `output.path`. A plugin that writes to the output root gets a `KUBB_PLUGIN_WARNING` and no namespaces.
- A namespace takes the PascalCase folder name. Name the folders with `group.name`.

For tag-grouped fetch clients, leave the fetch `sdk` option unset so React Query can import the standalone operation functions:

::code-group

```typescript [kubb.config.ts]
import { defineConfig } from 'kubb/config'
import { adapterOas } from '@kubb/adapter-oas'
import { pluginFetch } from '@kubb/plugin-fetch'
import { pluginReactQuery } from '@kubb/plugin-react-query'
import { pluginTs } from '@kubb/plugin-ts'

export default defineConfig({
  input: './petStore.yaml',
  output: { path: './src/gen', barrel: { type: 'named' } },
  adapter: adapterOas({ integerType: 'number' }),
  plugins: [
    pluginTs({ output: { path: 'types' } }),
    pluginFetch({
      output: { path: 'client', barrel: { type: 'named', namespace: true } },
      group: { type: 'tag', name: ({ group }) => `${group}Service` },
    }),
    pluginReactQuery({ output: { path: 'hooks' }, hooks: true }),
  ],
})
```

```typescript [src/gen/client/index.ts]
export * from './petService/index'
export * as PetService from './petService/index'
```

```typescript [src/example.ts]
import { PetService, getPetById } from './gen/client'

await PetService.getPetById({ path: { petId: 123 } })
await getPetById({ path: { petId: 123 } })
```

::

For a `pet` tag, the operations land in `src/gen/client/petService/`. Both calling styles work next to the generated hooks and query options. The example sets [`integerType: 'number'`](/extensions/kubb-labs/adapter-oas/options#integertype) to pass `123` as an `int64` id.

See [Namespaces for tag groups](#namespaces-for-tag-groups).

## Which barrel setting applies

Kubb writes the barrels after every plugin has run, so each barrel sees the final set of files. For each plugin, Kubb reads its `output.barrel` first, then the root [`output.barrel`](/docs/6.x/reference/configuration#outputbarrel), then `false`.

- The root `output.barrel` accepts only `type`, so it is always flat.
- Passing your own `output` to a plugin replaces its default `barrel: { type: 'named' }`, so the plugin falls back to the root setting.

| Root `output.barrel` | Plugin `output.barrel`                                                         | Plugin barrels               | Root barrel                      |
| -------------------- | ------------------------------------------------------------------------------ | ---------------------------- | -------------------------------- |
| `false` (default)    | Plugin default `{ type: 'named' }`                                             | Yes                          | No                               |
| `false` (default)    | Replaced by your own `output`, as in `pluginTs({ output: { path: 'types' } })` | No                           | No                               |
| `{ type }`           | Unset                                                                          | Yes, with the root `type`    | Yes                              |
| `{ type }`           | `{ type, … }`                                                                  | Yes, with the plugin setting | Yes                              |
| `{ type }`           | `false`                                                                        | No                           | Yes, without this plugin's files |

## When a plugin gets no barrel

| Case                                                            | Result                                                                                                                               |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `output.mode: 'file'`                                           | The root barrel re-exports the single file directly.                                                                                 |
| The plugin writes to the output root, with no own `output.path` | The root barrel picks up its files.                                                                                                  |
| `output.path` resolves outside the root `output.path`           | With a directory barrel, the build fails with `KUBB_PATH_TRAVERSAL`. With `barrel: false` or `mode: 'file'`, Kubb does not check it. |

## What goes into a barrel

- Every `.ts`, `.tsx`, `.js`, and `.jsx` file below the folder, sorted by name. Other `index.ts` files are not re-exported as leaves.
- The barrel file is always `index.ts`.
- With `type: 'named'`, a file without sources is re-exported whole.
- With `type: 'all'`, a file whose sources are all marked as not indexable is left out.
- With `nested`, a subfolder barrel is always chained with `export *`, also for `type: 'named'`, because the child barrel already lists the names.

A plugin's barrels get its `output.banner` and `output.footer` only when the plugin sets them, and never the default "Generated by Kubb" notice. The root barrel gets neither.

## Namespaces for tag groups

[`namespace`](#namespace) exposes each immediate subfolder as a named namespace, next to its standalone exports. With tag [`group`](/docs/6.x/reference/plugin-options#group)s, each group becomes a named service.

- A namespace takes the PascalCase folder name. A name that does not start with a letter gets an `_` prefix, and a name with no letters or digits becomes `_`.
- An enabled root barrel forwards the namespaces too.
- Editors can offer auto-imports for these namespaces when the generated files belong to the TypeScript project.

For a config with tag-grouped fetch clients and React Query, see the [`namespace` example](#namespace).
