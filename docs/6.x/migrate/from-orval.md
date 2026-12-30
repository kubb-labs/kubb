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

Projects that use orval to generate a fetch client, React Query hooks, Zod schemas, or MSW mocks. The examples use its `tags-split` mode and write to `src/api`.

> [!IMPORTANT]
> Kubb needs [Node.js 24.11 or later, but not 25](/docs/6.x/introduction/installation#prerequisites).

::steps{level="2"}

## Generate the types

Create a config that writes every type into `src/gen/types.ts`. `integerType: 'number'` keeps `int64` as `number` like orval, instead of Kubb's default `bigint`.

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

1. Change the `generate` script from `orval` to `kubb generate` and run it.
2. Replace the model imports as below, then run your type check.
3. Keep `src/api` until the last step. To pause, run `orval && kubb generate`.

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

> [!NOTE]
> `kubb add` also adds the plugin to `kubb.config.ts`. With a package manager, do that yourself. Add plugins in later steps the same way, then run `kubb generate`.

## Replace the client

Add `@kubb/plugin-fetch`, which writes one function per operation:

```typescript [kubb.config.ts]
pluginFetch({ baseURL: 'https://petstore3.swagger.io/api/v3', throwOnErrorDefault: false }),
```

- `baseURL`: your API's URL.
- `throwOnErrorDefault: false`: an error status resolves instead of throwing, as in orval's fetch client, with the body in `error` and no `data`.

Replace each call:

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

- The [interceptor](/extensions/kubb-labs/plugin-fetch/guides/configure-requests) sends the header on every request, like a custom `mutator`.
- To send a token only where the spec declares a security scheme, use `auth`:

  ```typescript [client.ts]
  client.setConfig({
    auth: (scheme) => (scheme.type === 'apiKey' ? apiKey : token),
  })
  ```

## Replace the query hooks

1. Add [`@kubb/plugin-react-query`](/extensions/kubb-labs/plugin-react-query), which needs `@tanstack/react-query` 5.82 or later.
2. Set `hooks: true` on it. Without it, Kubb writes only the query and mutation options and keys.
3. Replace each hook. The `data` of a Kubb hook holds the response body, not `{ data, status, headers }`:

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
> orval resolves an error status as `data`. Kubb sends it to the hook's `error` and `onError`, whatever `throwOnErrorDefault` says, so move `status` checks there.

## Replace the Zod schemas

1. Upgrade Zod 3 to Zod 4.
2. Add [`@kubb/plugin-zod`](/extensions/kubb-labs/plugin-zod).
3. Replace each import with its [Kubb name](#what-changes-in-generated-code).

Operation schemas refer to one schema per model, where orval inlines the model.

## Replace the mocks

> [!IMPORTANT]
> Upgrade to MSW 3 and `@faker-js/faker` 10 first. The generated code needs them.

Add [`@kubb/plugin-faker`](/extensions/kubb-labs/plugin-faker) and [`@kubb/plugin-msw`](/extensions/kubb-labs/plugin-msw), which [Mock API responses](/extensions/kubb-labs/plugin-msw/guides/mock-api) covers:

```typescript [kubb.config.ts]
pluginFaker(),
pluginMsw({ baseURL: 'https://petstore3.swagger.io/api/v3', parser: 'faker', handlers: true }),
```

- `baseURL`: the URL the handlers match. orval's handlers match any host.
- `parser: 'faker'`: a handler returns generated data, like orval's mocks.
- `handlers: true`: exports every handler as one list.

Replace the handlers and the mock data:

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

## Remove orval

Once nothing imports from `src/api`, delete it and `orval.config.ts`, and uninstall `orval`.

::

## Option mapping

| orval                   | Kubb                                                                                                    |
| ----------------------- | ------------------------------------------------------------------------------------------------------- |
| `output.schemas`        | [`pluginTs`](/extensions/kubb-labs/plugin-ts)                                                           |
| `httpClient: 'fetch'`   | [`pluginFetch`](/extensions/kubb-labs/plugin-fetch)                                                     |
| `httpClient: 'axios'`   | [`pluginAxios`](/extensions/kubb-labs/plugin-axios)                                                     |
| `output.baseUrl`        | [`baseURL`](/extensions/kubb-labs/plugin-fetch/options#baseurl) on `pluginFetch`                        |
| `mode: 'tags-split'`    | [`group: { type: 'tag' }`](/docs/6.x/reference/plugin-options#group) on each plugin                     |
| A custom `mutator`      | `client.setConfig()` and `client.interceptors`                                                          |
| `client: 'react-query'` | [`pluginReactQuery({ hooks: true })`](/extensions/kubb-labs/plugin-react-query/options#hooks)           |
| `client: 'zod'`         | [`pluginZod`](/extensions/kubb-labs/plugin-zod)                                                         |
| `mock: true`            | [`pluginMsw`](/extensions/kubb-labs/plugin-msw) and [`pluginFaker`](/extensions/kubb-labs/plugin-faker) |

`group` needs directory output, so remove the `output` option from `pluginTs` first.

## What changes in generated code

Operations take one object with `path`, `query`, and `body` groups instead of positional arguments.

| orval                      | Kubb                                                     |
| -------------------------- | -------------------------------------------------------- |
| `Pet` from `./api/model`   | `Pet` from `./gen/types`                                 |
| `PetStatus`                | `petStatusEnum` and `PetStatusEnumKey`                   |
| `GetPetByIdParams` (Zod)   | `getPetByIdPathSchema` from `./gen/zod/getPetByIdSchema` |
| `GetPetByIdResponse` (Zod) | `petSchema` from `./gen/zod/petSchema`                   |

## Known gaps

- `handlers` holds every operation, where orval writes one list per tag.
- When an operation has a `default` response, as `getPetById` does, `status === 200` does not narrow `data`. Call `getPetById(...).unwrap()`, which returns the success body and rejects on an error.
