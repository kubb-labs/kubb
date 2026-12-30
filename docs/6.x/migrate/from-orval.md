---
layout: doc
title: Move from orval to Kubb
description: Replace orval with Kubb. Generate the same types, then swap the client, query hooks, Zod schemas, and MSW mocks one step at a time.
outline: [2, 3]
order: 1
navigation:
  title: Move from orval
  icon: i-iconoir-git-fork
---

# Move from orval to Kubb

Replace one [orval](https://orval.dev) ([GitHub](https://github.com/orval-labs/orval)) output at a time, and stop after any step.

## Who this is for

Projects that generate a fetch client, React Query hooks, Zod schemas, or MSW mocks into `src/api` with orval, such as a `tags-split` config with `client: 'react-query'`, `httpClient: 'fetch'`, and `mock: true`.

::steps{level="2"}

## Generate the types

Create this config, which writes every type into `src/gen/types.ts`. `integerType: 'number'` keeps `int64` as `number` like orval, instead of Kubb's default `bigint`.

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

Install the packages it imports. `kubb add` needs the config file, adds the plugin to `plugins`, and leaves one already there unchanged. With a package manager, add each import and plugin call yourself. Later steps add plugins the same way, such as `kubb add plugin-fetch`.

:::code-group{sync="package-manager"}

```shell [kubb]
npm install -D kubb
kubb add adapter-oas
kubb add plugin-ts
```

```shell [pnpm]
pnpm add -D kubb@beta @kubb/adapter-oas@beta @kubb/plugin-ts@beta
```

```shell [npm]
npm install -D kubb@beta @kubb/adapter-oas@beta @kubb/plugin-ts@beta
```

```shell [yarn]
yarn add -D kubb@beta @kubb/adapter-oas@beta @kubb/plugin-ts@beta
```

```shell [bun]
bun add -d kubb@beta @kubb/adapter-oas@beta @kubb/plugin-ts@beta
```

:::

Change the `generate` script from `orval` to `kubb generate` and run it. Keep `src/api` until the last step, or run `orval && kubb generate` while you pause. Replace the model imports and run your type check:

:::code-group

```typescript [orval]
import { PetStatus } from './api/model'

const status: PetStatus = PetStatus.available
```

```typescript [Kubb]
import { petStatusEnum, type PetStatusEnumKey } from './gen/types'

const status: PetStatusEnumKey = petStatusEnum.available
```

:::

## Replace the client

Add `@kubb/plugin-fetch`, which writes one function per operation and needs no client package. Set `baseURL` to your API's URL:

```typescript [kubb.config.ts]
pluginFetch({ baseURL: 'https://petstore3.swagger.io/api/v3', throwOnErrorDefault: false }),
```

`throwOnErrorDefault: false` keeps the behavior of orval's fetch client: an error status resolves instead of throwing. Kubb puts the error body in `error`, not `data`, and leaves `data` undefined. Run `kubb generate` and replace each call:

:::code-group

```typescript [orval]
const { data, status } = await getPetById(1, {
  headers: { Authorization: `Bearer ${token}` },
})
```

```typescript [Kubb]
import { client } from './gen/.kubb/client'
import { getPetById } from './gen/clients/getPetById'

client.interceptors.request.use((request) => {
  request.headers['Authorization'] = `Bearer ${token}`
  return request
})
const { data, error, status } = await getPetById({ path: { petId: 1 } })
```

:::

The interceptor sends the header on every request, like a custom `mutator`. To send a credential only to operations that declare a security scheme, set `auth: (scheme) => (scheme.type === 'apiKey' ? apiKey : token)` with `client.setConfig()`. [Configure requests](/extensions/kubb-labs/plugin-fetch/guides/configure-requests) covers both.

## Replace the query hooks

Add [`@kubb/plugin-react-query`](/extensions/kubb-labs/plugin-react-query) after `pluginFetch` with `hooks: true`, which writes hooks such as `useGetPetById`. Without it, the plugin writes only the query and mutation options and keys. Run `kubb generate` and replace each hook. A hook's `data` holds the response body, not `{ data, status, headers }`:

:::code-group

```typescript [orval]
const { data } = useGetPetById(1)
const pet = data?.data
useAddPet().mutate({ data: { name: 'Rex', photoUrls: [] } })
```

```typescript [Kubb]
import { useAddPet } from './gen/hooks/useAddPet'
import { useGetPetById } from './gen/hooks/useGetPetById'

const { data: pet } = useGetPetById({ path: { petId: 1 } })
useAddPet().mutate({ body: { name: 'Rex', photoUrls: [] } })
```

:::

> [!WARNING]
> An error status goes to the hook's `error` and `onError`, whatever `throwOnErrorDefault` says. orval resolves it as `data`, so move any `status` check on `data` to the error handler.

## Replace the Zod schemas

Upgrade `zod` to v4 if the app is on Zod 3, then add [`@kubb/plugin-zod`](/extensions/kubb-labs/plugin-zod). orval inlines the model in each operation schema, while Kubb writes one schema per model, such as `petSchema` in `./gen/zod/petSchema`, that the operation schemas refer to. Run `kubb generate` and replace each import, such as `GetPetByIdParams` with `getPetByIdPathSchema` from `./gen/zod/getPetByIdSchema`.

## Replace the mocks

The generated code needs MSW 3 and `@faker-js/faker` 10, so upgrade older versions first. Add [`@kubb/plugin-faker`](/extensions/kubb-labs/plugin-faker) and [`@kubb/plugin-msw`](/extensions/kubb-labs/plugin-msw). `parser: 'faker'` makes a handler return generated data like orval's mocks, and `handlers: true` exports every handler as one list:

```typescript [kubb.config.ts]
pluginFaker(),
pluginMsw({ baseURL: 'https://petstore3.swagger.io/api/v3', parser: 'faker', handlers: true }),
```

Run `kubb generate` and replace the handlers and the mock data:

:::code-group

```typescript [orval]
export const server = setupServer(getGetPetByIdMockHandler({ name: 'Rex', photoUrls: [] }), ...getPetMock())
const pet = getGetPetByIdResponseMock({ name: 'Rex' })
```

```typescript [Kubb]
import { getPetByIdHandler } from './gen/handlers/getPetByIdHandler'
import { handlers } from './gen/handlers/handlers'
import { createPet } from './gen/mocks/createPet'

export const server = setupServer(getPetByIdHandler({ name: 'Rex', photoUrls: [] }), ...handlers)
const pet = createPet({ name: 'Rex' })
```

:::

[Mock API responses](/extensions/kubb-labs/plugin-msw/guides/mock-api) has more.

## Remove orval

Once nothing imports from `src/api`, delete it and `orval.config.ts`, and uninstall `orval`.

::

## Option mapping

| orval                   | Kubb                                                                                                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `output.schemas`        | [`pluginTs`](/extensions/kubb-labs/plugin-ts)                                                                                                                       |
| `httpClient: 'fetch'`   | [`pluginFetch`](/extensions/kubb-labs/plugin-fetch)                                                                                                                 |
| `httpClient: 'axios'`   | [`pluginAxios`](/extensions/kubb-labs/plugin-axios)                                                                                                                 |
| `output.baseUrl`        | [`baseURL`](/extensions/kubb-labs/plugin-fetch/options#baseurl) on `pluginFetch`                                                                                    |
| `mode: 'tags-split'`    | [`group: { type: 'tag' }`](/docs/6.x/reference/plugin-options#group) on each plugin. It needs directory output, so remove the `output` option from `pluginTs` first |
| A custom `mutator`      | `client.setConfig()` and `client.interceptors`                                                                                                                      |
| `client: 'react-query'` | [`pluginReactQuery({ hooks: true })`](/extensions/kubb-labs/plugin-react-query/options#hooks)                                                                       |
| `client: 'zod'`         | [`pluginZod`](/extensions/kubb-labs/plugin-zod)                                                                                                                     |
| `mock: true`            | [`pluginMsw`](/extensions/kubb-labs/plugin-msw) and [`pluginFaker`](/extensions/kubb-labs/plugin-faker)                                                             |

## What changes in generated code

Operations take one object with `path`, `query`, and `body` groups instead of positional arguments.

| orval                         | Kubb                                   |
| ----------------------------- | -------------------------------------- |
| `Pet` from `./api/model`      | `Pet` from `./gen/types`               |
| `PetStatus`                   | `petStatusEnum` and `PetStatusEnumKey` |
| `getPetById(1)`               | `getPetById({ path: { petId: 1 } })`   |
| `mutate({ data: pet })`       | `mutate({ body: pet })`                |
| `GetPetByIdResponse` (Zod)    | `petSchema`                            |
| `getGetPetByIdMockHandler()`  | `getPetByIdHandler()`                  |
| `getPetMock()`                | `handlers`                             |
| `getGetPetByIdResponseMock()` | `createPet()`                          |

## Known gaps

`handlers` holds every operation, where orval writes one list per tag.
