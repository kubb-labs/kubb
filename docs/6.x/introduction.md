---
layout: doc
title: Introduction - OpenAPI to TypeScript code generator
description: Generate TypeScript types, Axios and Fetch clients, TanStack Query hooks, Zod schemas, and Faker and MSW mocks from an OpenAPI spec with Kubb.
outline:
  - 2
  - 3
order: 0
navigation:
  title: Introduction
  icon: i-iconoir-info-circle
---

# Introduction to Kubb: turn your API spec into code

Kubb is an MIT-licensed generator that turns an API spec into types, clients, query hooks, validators, and mocks. Plugins in one `kubb.config.ts` pick the outputs, and rerunning Kubb keeps the code in step with the spec.

## What Kubb generates

| Output                     | Plugin                                                                                                                                                                           |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TypeScript types           | [`plugin-ts`](/extensions/kubb-labs/plugin-ts)                                                                                                                                   |
| HTTP clients               | [`plugin-axios`](/extensions/kubb-labs/plugin-axios), [`plugin-fetch`](/extensions/kubb-labs/plugin-fetch)                                                                       |
| Query hooks                | [`plugin-react-query`](/extensions/kubb-labs/plugin-react-query), [`plugin-vue-query`](/extensions/kubb-labs/plugin-vue-query), [`plugin-swr`](/extensions/kubb-labs/plugin-swr) |
| Validation schemas         | [`plugin-zod`](/extensions/kubb-labs/plugin-zod)                                                                                                                                 |
| Mocks                      | [`plugin-faker`](/extensions/kubb-labs/plugin-faker)                                                                                                                             |
| Request handlers           | [`plugin-msw`](/extensions/kubb-labs/plugin-msw)                                                                                                                                 |
| Tests                      | [`plugin-cypress`](/extensions/kubb-labs/plugin-cypress)                                                                                                                         |
| An MCP server for your API | [`plugin-mcp`](/extensions/kubb-labs/plugin-mcp)                                                                                                                                 |
| API documentation          | [`plugin-redoc`](/extensions/kubb-labs/plugin-redoc)                                                                                                                             |

The default [OpenAPI adapter](/extensions/kubb-labs/adapter-oas) reads OpenAPI 2.0, 3.0, 3.1, and 3.2.

## See it work

This config generates types and Zod schemas:

```typescript [kubb.config.ts]
import { defineConfig } from 'kubb/config'
import { pluginTs } from '@kubb/plugin-ts'
import { pluginZod } from '@kubb/plugin-zod'

export default defineConfig({
  input: './petStore.yaml',
  output: { path: './src/gen' },
  plugins: [pluginTs(), pluginZod()],
})
```

::spec-journey
::

## Start here

| To                             | Read                                                                                                                                                                                                  |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Try Kubb                       | [Generate your first client](/docs/6.x/tutorials/quickstart)                                                                                                                                          |
| Add it to a project            | [Installation](/docs/6.x/introduction/installation)                                                                                                                                                   |
| Pick a stack                   | [Configure generation](/docs/6.x/how-to/recipes)                                                                                                                                                      |
| Change names or generated code | [Resolvers](/docs/6.x/how-to/customize#resolvers), [macros](/docs/6.x/how-to/customize#macros), [printers](/docs/6.x/how-to/customize#printers)                                                       |
| Generate elsewhere             | [Build tools](/docs/6.x/integrations/build-tools), [CI](https://kubb.studio/docs/builds/publish-from-ci), [Studio](https://kubb.studio/docs/runners/connect-a-project), [AI assistants](/docs/6.x/ai) |
| Build a plugin                 | [Create a plugin](/docs/6.x/tutorials/creating-plugins)                                                                                                                                               |
| Look something up              | [Configuration](/docs/6.x/reference/configuration), [commands](/docs/6.x/reference/commands/), [Kit API](/docs/6.x/reference/kit)                                                                     |
| Understand or compare Kubb     | [Architecture](/docs/6.x/introduction/architecture), [Comparison](/docs/6.x/introduction/comparison)                                                                                                  |
| Migrate                        | [orval](/docs/6.x/migrate/from-orval), [HeyAPI](/docs/6.x/migrate/from-hey-api), [openapi-typescript](/docs/6.x/migrate/from-openapi-typescript), [Kubb v5](/docs/6.x/migrate/from-v5)                |
| Get help                       | [Discord](https://discord.gg/shfBFeczrm), [GitHub issues](https://github.com/kubb-labs/kubb/issues), [FAQ](/docs/6.x/community/faq)                                                                   |
