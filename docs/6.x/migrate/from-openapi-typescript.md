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

Projects that generate a `schema.d.ts` with openapi-typescript. It gets [no more updates, security fixes included](https://github.com/openapi-ts/openapi-typescript/issues/2874), and `openapi-fetch` and `openapi-react-query` are in [maintenance mode](https://github.com/openapi-ts/openapi-typescript/discussions/2559). Version 7.13.0 needs TypeScript 5 and fails on TypeScript 7, which Kubb supports.

::steps{level="2"}

## Generate the types

Create this config, which writes every type into `src/gen/types.ts`. `integerType: 'number'` keeps `int64` as `number` instead of Kubb's default `bigint`.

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

Change the `generate` script to `kubb generate` and run it. Keep `schema.d.ts` until the last step, since `openapi-fetch` reads it, and keep running openapi-typescript before `kubb generate` while you pause. Replace each type lookup with its [named type](#what-changes-in-generated-code) and run your type check.

## Replace openapi-fetch

Add `@kubb/plugin-fetch`, which writes a function per operation:

```typescript [kubb.config.ts]
pluginFetch({ baseURL: 'https://petstore.swagger.io/v2', throwOnErrorDefault: false }),
```

`throwOnErrorDefault: false` keeps the `openapi-fetch` behavior: an error status resolves with `error` set instead of throwing. Run `kubb generate` and replace each call:

:::code-group

```typescript [openapi-fetch]
const client = createClient<paths>({ baseUrl: 'https://petstore.swagger.io/v2' })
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

Like the middleware, the interceptor sends the header on every request. To send a credential only to operations that declare a security scheme, set `auth: (scheme) => (scheme.type === 'apiKey' ? apiKey : token)` with `client.setConfig()`. [Configure requests](/extensions/kubb-labs/plugin-fetch/guides/configure-requests) covers both.

## Replace openapi-react-query

Add [`@kubb/plugin-react-query`](/extensions/kubb-labs/plugin-react-query) after `pluginFetch`. Run `kubb generate` and replace each call:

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
| `client.use({ onRequest })` | `client.interceptors.request.use()`                                                        |
| `openapi-react-query`       | [`pluginReactQuery`](/extensions/kubb-labs/plugin-react-query)                             |

## What changes in generated code

A response type is named after its status, such as `GetPetByIdStatus200`. When the response has more than one media type, as `getPetById` has JSON and XML in the Petstore spec, each gets a suffix, such as `GetPetByIdStatus200Json`.

| openapi-typescript                                                              | Kubb                      |
| ------------------------------------------------------------------------------- | ------------------------- |
| `components['schemas']['Pet']`                                                  | `Pet`                     |
| `paths['/pet/{petId}']['get']['parameters']['path']`                            | `GetPetByIdPath`          |
| `paths['/pet/{petId}']['get']['responses'][200]['content']['application/json']` | `GetPetByIdStatus200Json` |

## Known gaps

Kubb writes no `paths` or `components` type to index by URL, method, or schema name. Code that builds types from those lookups needs the named type of each operation instead.
