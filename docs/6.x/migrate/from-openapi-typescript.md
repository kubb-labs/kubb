---
layout: doc
title: Move from openapi-typescript to Kubb
description: Replace openapi-typescript, openapi-fetch, and openapi-react-query with Kubb. Generate the same types, then swap the client and hooks one step at a time.
outline: [2, 3]
order: 3
navigation:
  title: Move from openapi-typescript
  icon: i-iconoir-git-fork
---

# Move from openapi-typescript to Kubb

Replace [openapi-typescript](https://openapi-ts.dev) ([GitHub](https://github.com/openapi-ts/openapi-typescript)), `openapi-fetch`, and `openapi-react-query` one at a time, and stop after any step.

## Who this is for

Projects that generate a `schema.d.ts` with openapi-typescript:

- It gets [no more updates, security fixes included](https://github.com/openapi-ts/openapi-typescript/issues/2874).
- `openapi-fetch` and `openapi-react-query` are in [maintenance mode](https://github.com/openapi-ts/openapi-typescript/discussions/2559).
- Version 7.13.0 needs TypeScript 5 and fails on TypeScript 7, which Kubb supports.

Kubb needs [Node.js 24.11 or later, or 26 and later](/docs/6.x/introduction/installation#prerequisites).

::steps{level="2"}

## Generate the types

Create a config that writes every type into `src/gen/types.ts`. `integerType: 'number'` keeps `int64` as `number` instead of Kubb's default `bigint`.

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

1. Change the `generate` script to `kubb generate` and run it.
2. Replace each type lookup with its [named type](#what-changes-in-generated-code), then run your type check.
3. Keep `schema.d.ts` until the last step, since `openapi-fetch` reads it. To pause, run openapi-typescript before `kubb generate`.

> [!NOTE]
> `kubb add` also writes a plugin's missing import and call to `kubb.config.ts`. With a package manager, add them yourself. Add plugins in later steps the same way, then run `kubb generate`.

## Replace openapi-fetch

Add `@kubb/plugin-fetch`. It writes one function per operation and needs no client package:

```typescript [kubb.config.ts]
pluginFetch({ baseURL: 'https://petstore3.swagger.io/api/v3', throwOnErrorDefault: false }),
```

`throwOnErrorDefault: false` resolves an error status with `error` set instead of throwing, as in `openapi-fetch`.

Replace each call:

:::code-group

```typescript [openapi-fetch]
const client = createClient<paths>({ baseUrl: 'https://petstore3.swagger.io/api/v3' })
client.use({
  onRequest({ request }) {
    request.headers.set('Authorization', `Bearer ${token}`)
    return request
  },
})
const { data, error } = await client.GET('/pet/{petId}', { params: { path: { petId: 1 } } })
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

- The [interceptor](/extensions/kubb-labs/plugin-fetch/guides/configure-requests) sends the header on every request, like the middleware.
- To send a token only where the spec declares a security scheme, call `client.setConfig({ auth: (scheme) => (scheme.type === 'apiKey' ? apiKey : token) })`.

## Replace openapi-react-query

Add [`@kubb/plugin-react-query`](/extensions/kubb-labs/plugin-react-query), which needs `@tanstack/react-query` 5.82 or later. Replace each call:

:::code-group

```typescript [openapi-react-query]
const { data } = $api.useQuery('get', '/pet/{petId}', { params: { path: { petId: 1 } } })
const { mutate } = $api.useMutation('post', '/pet')
```

```typescript [Kubb]
import { useMutation, useQuery } from '@tanstack/react-query'
import { addPetMutationOptions } from './gen/hooks/useAddPet'
import { getPetByIdQueryOptions } from './gen/hooks/useGetPetById'

const { data } = useQuery(getPetByIdQueryOptions({ path: { petId: 1 } }))
const { mutate } = useMutation(addPetMutationOptions())
```

:::

## Remove openapi-typescript

Once nothing imports `schema.d.ts`, `openapi-fetch`, or `openapi-react-query`, delete `schema.d.ts` and uninstall all three packages.

::

## Option mapping

| openapi-typescript          | Kubb                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------ |
| The CLI with `-o`           | [`pluginTs`](/extensions/kubb-labs/plugin-ts) with `output: { path: 'types.ts' }`          |
| `--enum`                    | [`enum: { type: 'enum' }`](/extensions/kubb-labs/plugin-ts/options#enumtype) on `pluginTs` |
| `openapi-fetch`             | [`pluginFetch`](/extensions/kubb-labs/plugin-fetch)                                        |
| `createClient({ baseUrl })` | `client.setConfig({ baseURL })`                                                            |
| `openapi-react-query`       | [`pluginReactQuery`](/extensions/kubb-labs/plugin-react-query)                             |

## What changes in generated code

- A response type is named after its status, such as `GetPetByIdStatus200`.
- With JSON and XML bodies, that name is the union of `GetPetByIdStatus200Json` and `GetPetByIdStatus200Xml`.

| openapi-typescript                                                              | Kubb                      |
| ------------------------------------------------------------------------------- | ------------------------- |
| `components['schemas']['Pet']`                                                  | `Pet`                     |
| `paths['/pet/{petId}']['get']['parameters']['path']`                            | `GetPetByIdPath`          |
| `paths['/pet/{petId}']['get']['responses'][200]['content']['application/json']` | `GetPetByIdStatus200Json` |

## Known gaps

- **Errors**: a failed query throws the error body in `openapi-react-query`. Kubb throws a [`ResponseError`](/extensions/kubb-labs/plugin-fetch/guides/error-handling) with the body in `error.data`.
- **Lookup types**: Kubb writes no `paths` or `components` type. Code that indexes them needs each operation's named type.
