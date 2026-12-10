---
layout: doc
title: Migrate Kubb v4 to v5 - Config and plugin changes
description: Upgrade a Kubb v4 project to v5 with before and after tables for
  the config, the OpenAPI adapter, shared options, and each official plugin.
outline:
  - 2
  - 3
order: 4
navigation:
  title: Upgrade to v5
  icon: i-iconoir-transition-up
---

# Upgrade from v4 to v5

## Who this is for

Projects on Kubb v4. v5 needs Node.js 22.22 or later, also in CI and Docker.

::steps{level="2"}

## Update the packages {#before-you-start}

Update `kubb` and your plugins to v5. Package names stay, except:

| v4 package                                                | v5                                                             |
| --------------------------------------------------------- | -------------------------------------------------------------- |
| `@kubb/plugin-oas`                                        | Remove. `kubb` includes the [OpenAPI adapter](#adapter-oas)    |
| `@kubb/plugin-client` with `client: 'axios'` or `'fetch'` | [`@kubb/plugin-axios` or `@kubb/plugin-fetch`](#plugin-client) |
| `@kubb/plugin-client` with your own client module         | Keep                                                           |
| `@kubb/plugin-solid-query`, `@kubb/plugin-svelte-query`   | Remove                                                         |

## Migrate the config {#migrate-the-config}

Move each option with the [option mapping](#option-mapping), and set the old value where you rely on a [changed default](#defaults-that-changed).

## Update the call sites

Calls take one `{ body, path, query, headers }` object. A group with a required parameter is required. An unused one is `never`. Client calls return the full result: read `data`, call `.unwrap()`, or set `returnType: 'data'`.

:::code-group

```typescript [v4]
const pet = await getPet(1)
useUpdatePet().mutate({ petId, data: pet })
```

```typescript [v5]
const { data: pet } = await getPet({ path: { petId: 1 } })
useUpdatePet().mutate({ path: { petId }, body: pet })
```

:::

## Verify the upgrade {#verify-the-upgrade}

Run `kubb generate` and type-check. Fix [renamed imports](#renamed-output) first.

::

## Option mapping

### Config

| v4                                     | v5                                                                                                     |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `defineConfig` from `@kubb/core`       | From `kubb/config`                                                                                     |
| `input: { path }` or `input: { data }` | The path, URL, spec string, or object itself. The wrapper fails with `KUBB_LEGACY_INPUT`               |
| `output.storage`                       | Top-level `storage`, with helpers from `kubb/kit`                                                      |
| `hooks.done`, `KUBB_HOOK_FAILED`       | `output.postGenerate` (strings or `{ name, command }` objects), `KUBB_POST_GENERATE_FAILED`            |
| `--debug`, `--log-level debug`         | `--reporter file`, `--log-level verbose`, or a [reporter](/docs/5.x/reference/configuration#reporters) |

### OpenAPI adapter {#adapter-oas}

`defineConfig` adds `adapterOas()`. To pass options, install `@kubb/adapter-oas` and set `adapter`.

| v4                                                                                                  | v5 on `adapterOas`                    |
| --------------------------------------------------------------------------------------------------- | ------------------------------------- |
| `dateType`, `integerType`, `unknownType`, `emptySchemaType`, `enumSuffix`, `contentType` on plugins | The same names, set once              |
| `serverIndex`, `serverVariables`                                                                    | `server: { index, variables }`        |
| `discriminator: 'strict'`, `'inherit'`                                                              | `'preserve'` (default), `'propagate'` |
| `validate`                                                                                          | Now `false` by default                |

### Output layout {#output-layout}

| v4 `output.barrelType`      | v5 `output.barrel`                |
| --------------------------- | --------------------------------- |
| `'named'`                   | `{ type: 'named' }`               |
| `'all'`                     | `{ type: 'all' }`                 |
| `'propagate'` (plugin only) | `{ type: 'named', nested: true }` |
| `false`                     | `false`                           |

- An `output` you pass to a plugin replaces its default named barrel, so repeat `barrel` in it.
- `output.mode` follows `output.path`: a file extension means one file, otherwise a directory. `group` with file mode fails with `KUBB_INVALID_PLUGIN_OPTIONS`.
- Tag folders drop `Controller`, or `Requests` for Cypress and MCP. To keep it, set ``group: { type: 'tag', name: ({ group }) => `${group}Controller` }``.

### Shared plugin options {#shared-plugin-options}

| v4                                             | v5                                                                                                                                                                              |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `transformers.name`                            | [`resolver.name`](/docs/5.x/how-to/customize#resolvers). Input casing can differ, so call the exported resolver for the default                                                 |
| `transformers.schema`, `mapper`                | `macros`. A `mapper` can also become a `printer.nodes` override                                                                                                                 |
| `generators`                                   | A custom plugin with [templates](/docs/5.x/reference/kit/templates)                                                                                                             |
| `paramsType`, `pathParamsType`, `paramsCasing` | The grouped object with spec names. For camelCase path params, set [`pathParamsCasing: 'camelcase'`](/extensions/kubb-labs/adapter-oas/options#pathparamscasing) on the adapter |

### HTTP clients {#plugin-client}

| v4                                     | v5                                                                                                                                      |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `pluginClient({ client: 'axios' })`    | `pluginAxios()`, or `pluginFetch()` for `'fetch'`                                                                                       |
| `clientType`, `wrapper`                | [`sdk`](/extensions/kubb-labs/plugin-axios/options#sdk), a class per tag. Leave it unset for the standalone functions query plugins use |
| `dataReturnType`                       | `returnType`, default `'full'`                                                                                                          |
| `parser: 'zod'`, `parser: 'client'`    | `validator: 'zod'`, `validator: false` (default)                                                                                        |
| `importPath` to your own client module | `pluginClient({ importPath })`, without `sdk` or `baseURL`                                                                              |

### Other plugins {#plugin-react-query}

| Plugin                                                                                                                       | Change                                                                                                                                                                                                                    |
| ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [TypeScript](/extensions/kubb-labs/plugin-ts/options)                                                                        | `enumType`, `enumTypeSuffix`, `enumKeyCasing` become `enum.type`, `.typeSuffix`, `.keyCasing`. `'asPascalConst'` becomes `{ type: 'asConst', constCasing: 'pascalCase' }`                                                 |
| [Zod](/extensions/kubb-labs/plugin-zod/options)                                                                              | Upgrade `zod` to v4. Remove `version`. `typed` becomes `inferred: true`, `wrapOutput` a `printer.nodes` override decorating `this.base(node)`                                                                             |
| [React Query](/extensions/kubb-labs/plugin-react-query/options), [Vue Query](/extensions/kubb-labs/plugin-vue-query/options) | Register a client plugin (Axios, Fetch, Ky, or `@kubb/plugin-client`) and move `baseURL` and validation to it. Remove `parser`. Use the runtime key helper, not `*MutationKey` types. Defer with `enabled` or `skipToken` |
| [SWR](/extensions/kubb-labs/plugin-swr/options)                                                                              | React Query's client changes. Remove `mutation.paramsToTrigger`. Skip with `shouldFetch: false`                                                                                                                           |
| [Faker](/extensions/kubb-labs/plugin-faker/options)                                                                          | Remove `paramsCasing` and `mapper`                                                                                                                                                                                        |
| [Cypress](/extensions/kubb-labs/plugin-cypress/options)                                                                      | Remove `dataReturnType`. Helpers take `*Options`, then `Partial<Cypress.RequestOptions>`, and yield `Cypress.Chainable<T>`                                                                                                |
| [MCP](/extensions/kubb-labs/plugin-mcp/options)                                                                              | Register TypeScript, Zod, and a client plugin (`client` selects it). Move `baseURL` to it. Remove `paramsCasing`                                                                                                          |

## What changes in generated code

### Defaults that changed {#defaults-that-changed}

| Behavior                  | v4                   | v5                                             | Keep v4 behavior with                                           |
| ------------------------- | -------------------- | ---------------------------------------------- | --------------------------------------------------------------- |
| `output.format`           | `'prettier'`         | `false`                                        | `format: 'prettier'`                                            |
| `output.lint`             | `'auto'`             | `false`                                        | `lint: 'auto'`                                                  |
| Root barrel               | `'named'`            | `false`                                        | `output.barrel: { type: 'named' }`                              |
| Tag folder                | `<tag>Controller`    | `<tag>`                                        | [`group.name`](#output-layout)                                  |
| React and Vue Query hooks | Generated            | `hooks: false`: keys and option factories only | `hooks: true`                                                   |
| Client errors             | Returned             | Thrown, `throwOnErrorDefault: true`            | `throwOnErrorDefault: false`, or `throwOnError: false` per call |
| OpenAPI `int64`           | `number`             | `bigint`                                       | `integerType: 'number'` on the adapter                          |
| SWR mutation arguments    | Trigger shape opt-in | Always passed through `trigger()`              | No option                                                       |

### Renamed output

- TypeScript request types are `*Options`, with spec names such as `pet_id`. Enums default to an `as const` object plus a `*Key` union. Inline enum names are scoped to their operation.
- Zod response schemas include the status, such as `listPetsStatus200Schema` for `listPets200Schema`, and the inferred alias `PetSchema` is now `PetSchemaType`.
- React Query `TData` holds only 2xx responses, and errors use `TError`.
- Cypress imports use `*Options` and `*Response` names.

::collapsible{name="less common changes"}

| Area        | Change                                                                                                                                                                                                       |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Output      | `format: 'auto'` and `lint: 'auto'` try oxc first                                                                                                                                                            |
| Clients     | The `auth` resolver follows the spec's security schemes                                                                                                                                                      |
| TypeScript  | Open string unions use `(string & {})`. Shared discriminated-union fields move into a common intersection. JSDoc drops `@type`, adds a `Format:` line and the spec's examples                                |
| Zod         | Chained Zod 4 calls, functional wrappers with `mini: true`, getters only for circular references                                                                                                             |
| React Query | `client` (`'axios' \| 'fetch' \| 'ky' \| 'client'`) is detected when exactly one is registered. The trailing client config excludes the request groups, `url`, and `throwOnError`. Suspense hooks always run |
| Vue Query   | Parameter groups accept `MaybeRefOrGetter`, unwrapped with `toValue()`                                                                                                                                       |
| Faker       | Factories take a generic `TData`, so overrides keep their types                                                                                                                                              |
| MSW         | Handlers for an operation with a body accept a typed `HttpResponseResolver`                                                                                                                                  |
| Cypress     | HTTP methods are uppercase                                                                                                                                                                                   |
| MCP         | Handlers get `*Options` plus the `ServerContext` and read `res.data`                                                                                                                                         |

::

## Known gaps {#v4-upgrade-edge-cases}

No v5 option replaces:

- `output.override`. Use a storage driver to control writes.
- `kubb:debug` hooks and `createDebugger`.
- Client `operations`, `clientType: 'staticClass'`, `bundle`, `urlType`. The client goes to `.kubb/client.ts`. URL-only helpers need a custom plugin.
- Zod `operations`. Its operation and path maps need a custom plugin.
- A Cypress validator.
