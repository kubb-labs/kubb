---
layout: doc
title: Move from HeyAPI to Kubb
description: Replace HeyAPI (@hey-api/openapi-ts) with Kubb. Generate the same types, then swap the SDK, TanStack Query options, and Zod schemas one step at a time.
outline: [2, 3]
order: 2
navigation:
  title: Move from HeyAPI
  icon: i-iconoir-git-fork
---

# Move from HeyAPI to Kubb

Replace one [HeyAPI](https://heyapi.dev) ([GitHub](https://github.com/hey-api/hey-api)) plugin at a time, and stop after any step.

## Who this is for

Projects that use the `typescript`, `sdk`, `client-fetch`, `@tanstack/react-query`, or `zod` plugin of `@hey-api/openapi-ts`. The examples write to `src/client`.

Version 0.99.0 fails on TypeScript 7, which Kubb supports.

> [!IMPORTANT]
> Kubb needs [Node.js 24.11 or later, but not 25](/docs/6.x/introduction/installation#prerequisites).

::steps{level="2"}

## Generate the types

Create a config that writes every type into `src/gen/types.ts`, like HeyAPI's `types.gen.ts`. `integerType: 'number'` keeps `int64` as `number` instead of Kubb's default `bigint`.

```typescript [kubb.config.ts]
import { defineConfig } from 'kubb/config'
import { adapterOas } from '@kubb/adapter-oas'
import { pluginTs } from '@kubb/plugin-ts'

export default defineConfig({
  input: './openapi.yaml',
  output: { path: './src/gen' },
  adapter: adapterOas({ integerType: 'number' }),
  plugins: [pluginTs({ output: { path: 'types.ts' } })],
})
```

Install the packages it imports:

:::code-group{sync="package-manager"}

```shell [kubb]
npm install -D kubb
kubb add adapter-oas
kubb add plugin-ts
```

```shell [pnpm]
pnpm add -D kubb @kubb/adapter-oas @kubb/plugin-ts
```

```shell [npm]
npm install -D kubb @kubb/adapter-oas @kubb/plugin-ts
```

```shell [yarn]
yarn add -D kubb @kubb/adapter-oas @kubb/plugin-ts
```

```shell [bun]
bun add -d kubb @kubb/adapter-oas @kubb/plugin-ts
```

:::

1. Change the `generate` script from `openapi-ts` to `kubb generate` and run it.
2. Replace the type imports with their [new names](#what-changes-in-generated-code), then run your type check.
3. Keep `src/client` until the last step. To pause, run `openapi-ts && kubb generate`.

> [!NOTE]
> `kubb add` also adds the plugin to `kubb.config.ts`. With a package manager, do that yourself. Add plugins in later steps the same way, then run `kubb generate`.

## Replace the SDK and client

Add `@kubb/plugin-fetch`, which writes one function per operation:

```typescript [kubb.config.ts]
pluginFetch({ baseURL: 'https://petstore3.swagger.io/api/v3', throwOnErrorDefault: false }),
```

- `baseURL`: HeyAPI reads it from the spec's top-level `servers`. Kubb does not, so set it.
- `throwOnErrorDefault: false`: an error status resolves with `error` set instead of throwing, as in HeyAPI.

Replace each import. Calls keep their shape:

:::code-group

```typescript [HeyAPI]
import { getPetById } from './client'
import { client } from './client/client.gen'

client.interceptors.request.use((request) => {
  request.headers.set('X-Client', 'web')
  return request
})
const { data, error } = await getPetById({ path: { petId: 1 } })
```

```typescript [Kubb]
import { client } from './gen/.kubb/client'
import { getPetById } from './gen/clients/getPetById'

client.interceptors.request.use((request) => {
  request.headers['X-Client'] = 'web'
  return request
})
const { data, error, status } = await getPetById({ path: { petId: 1 } })
```

:::

- `status` narrows `data` and `error`, unless the operation declares a `default` response, as `getPetById` does.
- [Configure requests](/extensions/kubb-labs/plugin-fetch/guides/configure-requests) covers `auth` and interceptors.

## Replace TanStack Query

1. Add [`@kubb/plugin-react-query`](/extensions/kubb-labs/plugin-react-query), which needs `@tanstack/react-query` 5.82 or later.
2. Rename the options imports. Their arguments stay the same:

:::code-group

```typescript [HeyAPI]
import { addPetMutation, getPetByIdOptions } from './client/@tanstack/react-query.gen'
```

```typescript [Kubb]
import { addPetMutationOptions } from './gen/hooks/useAddPet'
import { getPetByIdQueryOptions } from './gen/hooks/useGetPetById'
```

:::

## Replace the Zod schemas

1. Upgrade Zod 3 to Zod 4.
2. Add [`@kubb/plugin-zod`](/extensions/kubb-labs/plugin-zod).
3. Replace each import with its [Kubb name](#what-changes-in-generated-code). Kubb writes one file per schema, such as `./gen/zod/petSchema`.
4. If `@hey-api/sdk` has `validator: true`, set this on `pluginFetch`: `validator: { request: 'zod', params: 'zod', response: 'zod' }`.

## Remove HeyAPI

Once nothing imports from `src/client`, delete it and `openapi-ts.config.ts`, and uninstall `@hey-api/openapi-ts`.

::

## Option mapping

| HeyAPI                                      | Kubb                                                                                          |
| ------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `input`, `output`                           | `input`, `output.path`                                                                        |
| `@hey-api/typescript`                       | [`pluginTs`](/extensions/kubb-labs/plugin-ts)                                                 |
| `@hey-api/client-fetch` with `@hey-api/sdk` | [`pluginFetch`](/extensions/kubb-labs/plugin-fetch)                                           |
| `@hey-api/client-axios` with `@hey-api/sdk` | [`pluginAxios`](/extensions/kubb-labs/plugin-axios)                                           |
| `validator: true` on `@hey-api/sdk`         | [`validator`](/extensions/kubb-labs/plugin-fetch/options#validator) on `pluginFetch`          |
| `@tanstack/react-query`                     | [`pluginReactQuery`](/extensions/kubb-labs/plugin-react-query)                                |
| `useQuery: true` on `@tanstack/react-query` | [`pluginReactQuery({ hooks: true })`](/extensions/kubb-labs/plugin-react-query/options#hooks) |
| `zod`                                       | [`pluginZod`](/extensions/kubb-labs/plugin-zod)                                               |

## What changes in generated code

- A response type is named after its status, such as `GetPetByIdStatus200`.
- With JSON and XML bodies, that name is the union of `GetPetByIdStatus200Json` and `GetPetByIdStatus200Xml`.
- Schema types keep their names.

| HeyAPI                                | Kubb                                  |
| ------------------------------------- | ------------------------------------- |
| `GetPetByIdData`                      | `GetPetByIdOptions`                   |
| `GetPetByIdData['path']`              | `GetPetByIdPath`                      |
| `GetPetByIdResponse`                  | `GetPetByIdStatus200Json`             |
| `client.setConfig({ baseUrl, auth })` | `client.setConfig({ baseURL, auth })` |
| `zPet`                                | `petSchema`                           |
| `zGetPetByIdPath`                     | `getPetByIdPathSchema`                |

## Known gaps

| When                                                    | HeyAPI                  | Kubb                                                                                                               |
| ------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------ |
| A query fails, or a call with `throwOnError: true` does | Throws the error body   | Throws a [`ResponseError`](/extensions/kubb-labs/plugin-fetch/guides/error-handling) with the body in `error.data` |
| An operation has several security schemes               | Sends the token to each | Sends the first requirement whose schemes all get a token                                                          |

For several schemes, return one token per scheme: `auth: (scheme) => (scheme.type === 'apiKey' ? apiKey : token)`.
