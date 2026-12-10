---
layout: doc
title: Configure generation - Common Kubb recipes
description: Configure common Kubb stacks, formatting, linting, post-generate commands, a CI check, reviewable diffs, barrel files, git inputs, what a spec may read, watch mode, and several specs in one run.
outline:
  - 2
  - 3
order: 2
navigation:
  title: Configure generation
  icon: i-iconoir-flask
---

# Configure generation

Each recipe is a complete `kubb.config.ts` for a project set up with [Installation](/docs/5.x/introduction/installation). Replace `./petStore.yaml` with your spec, install the listed packages, and run `npx kubb generate`.

The `kubb` tab uses [`kubb add`](/docs/5.x/reference/commands/add), which installs each plugin at the version the [extension registry](/extensions) pins. It also installs the runtime libraries a plugin lists, such as `axios`. Keep the `npm install` line for the rest. `kubb add` edits your `kubb.config.ts`, so run [`npx kubb init`](/docs/5.x/reference/commands/init) first if you have none.

> [!WARNING]
> With `clean: true`, Kubb removes `./src/gen` before it generates, so keep your own files elsewhere.

## Pick a stack

::tabs

:::tabs-item{label="React Query"}

Types, an Axios client, and [TanStack Query](https://tanstack.com/query) hooks for React.

::::code-group

```shell [kubb]
npx kubb add plugin-ts
npx kubb add plugin-axios
npx kubb add plugin-react-query
npm install axios react @tanstack/react-query
```

```shell [npm]
npm install -D kubb typescript @kubb/plugin-ts @kubb/plugin-axios @kubb/plugin-react-query
npm install axios react @tanstack/react-query
```

::::

```typescript [kubb.config.ts]
import { defineConfig } from 'kubb/config'
import { pluginTs } from '@kubb/plugin-ts'
import { pluginAxios } from '@kubb/plugin-axios'
import { pluginReactQuery } from '@kubb/plugin-react-query'

export default defineConfig({
  input: './petStore.yaml',
  output: { path: './src/gen', clean: true },
  plugins: [pluginTs(), pluginAxios(), pluginReactQuery({ hooks: true })],
})
```

:::

:::tabs-item{label="Vue Query"}

Types, an Axios client, and [TanStack Query](https://tanstack.com/query) composables for Vue.

::::code-group

```shell [kubb]
npx kubb add plugin-ts
npx kubb add plugin-axios
npx kubb add plugin-vue-query
npm install axios vue @tanstack/vue-query
```

```shell [npm]
npm install -D kubb typescript @kubb/plugin-ts @kubb/plugin-axios @kubb/plugin-vue-query
npm install axios vue @tanstack/vue-query
```

::::

```typescript [kubb.config.ts]
import { defineConfig } from 'kubb/config'
import { pluginTs } from '@kubb/plugin-ts'
import { pluginAxios } from '@kubb/plugin-axios'
import { pluginVueQuery } from '@kubb/plugin-vue-query'

export default defineConfig({
  input: './petStore.yaml',
  output: { path: './src/gen', clean: true },
  plugins: [pluginTs(), pluginAxios(), pluginVueQuery({ hooks: true })],
})
```

:::

:::tabs-item{label="Zod and MSW"}

[Zod](https://zod.dev) validation, and [MSW](https://mswjs.io) request handlers that return [Faker.js](https://fakerjs.dev) mock data.

::::code-group

```shell [kubb]
npx kubb add plugin-ts
npx kubb add plugin-zod
npx kubb add plugin-faker
npx kubb add plugin-msw
npm install zod msw @faker-js/faker
```

```shell [npm]
npm install -D kubb typescript @kubb/plugin-ts @kubb/plugin-zod @kubb/plugin-faker @kubb/plugin-msw
npm install zod msw @faker-js/faker
```

::::

```typescript [kubb.config.ts]
import { defineConfig } from 'kubb/config'
import { pluginTs } from '@kubb/plugin-ts'
import { pluginZod } from '@kubb/plugin-zod'
import { pluginFaker } from '@kubb/plugin-faker'
import { pluginMsw } from '@kubb/plugin-msw'

export default defineConfig({
  input: './petStore.yaml',
  output: { path: './src/gen', clean: true },
  plugins: [pluginTs(), pluginZod(), pluginFaker(), pluginMsw({ parser: 'faker', handlers: true })],
})
```

:::

::

To use the global `fetch` instead of Axios, replace `pluginAxios` with [`pluginFetch`](/extensions/kubb-labs/plugin-fetch) from `@kubb/plugin-fetch`.

## Format, lint, and run commands after generation

- `format` and `lint` take a tool name, or `'auto'` for the first one installed. Install the tools first, such as `npm install -D @biomejs/biome oxlint`.
- [`output.postGenerate`](/docs/5.x/reference/configuration#outputpostgenerate) runs shell commands after formatting and linting. Here it runs a `typecheck` script in `package.json`, such as `"typecheck": "tsc --noEmit"`.

```typescript [kubb.config.ts]
import { defineConfig } from 'kubb/config'
import { pluginTs } from '@kubb/plugin-ts'

export default defineConfig({
  input: './petStore.yaml',
  output: {
    path: './src/gen',
    clean: true,
    format: 'biome',
    lint: 'oxlint',
    postGenerate: ['npm run typecheck'],
  },
  plugins: [pluginTs()],
})
```

## Check generated code in CI

When you commit the generated files, [`kubb generate --check`](/docs/5.x/reference/commands/generate#check-mode) fails the pipeline if they no longer match the spec and config. It writes nothing, and lists each file that would change with its line counts.

When the job exits with code 1, run `npx kubb generate` and commit the result. Code 2 means the config or the generation failed, or a flag in the job is wrong. See [Exit codes](/docs/5.x/reference/commands/generate#exit-codes).

Commit [`kubb-lock.json`](/docs/5.x/reference/commands/generate#kubb-lock) with the generated files. The check reads it to recognize formatted output, so the job needs no formatter or linter.

::code-group

```yaml [.github/workflows/kubb-check.yml]
name: Kubb check

on:
  pull_request:

jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npx kubb generate --check
```

```yaml [.gitlab-ci.yml]
kubb-check:
  image: node:22
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
  script:
    - npm ci
    - npx kubb generate --check
```

::

To see which generated files changed against the base branch, publish a [Studio build](/docs/5.x/integrations/ci) in the same pipeline.

## Keep generated diffs reviewable {#reviewable-diffs}

Mark the output and the lockfile as generated so GitHub collapses them in pull requests. Use your `output.path` without the leading `./`:

```text [.gitattributes]
src/gen/** linguist-generated=true
kubb-lock.json linguist-generated=true
```

For a large spec, add [`group: { type: 'tag' }`](/docs/5.x/reference/plugin-options#group) to each plugin so a change stays in one folder. For one file per plugin, give `output.path` an extension: `pluginTs({ output: { path: 'types.ts' } })`.

## Add barrel files {#barrel-files}

A barrel is an `index.ts` that re-exports a folder. `defineConfig` registers [`@kubb/plugin-barrel`](/extensions/kubb-labs/plugin-barrel) for you, with these defaults:

| Barrel                                          | Default                                                | Change it with                                               |
| ----------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------ |
| Root, such as `src/gen/index.ts`                | Off                                                    | `output.barrel` on `defineConfig`                            |
| Plugin folder, such as `src/gen/types/index.ts` | `{ type: 'named' }` from the plugin's default `output` | `barrel` inside the plugin's `output`, or `false` to drop it |

This config turns on the root barrel, writes `export *` barrels in every TypeScript subfolder, and leaves the Zod files out of all barrels:

```typescript [kubb.config.ts]
import { defineConfig } from 'kubb/config'
import { pluginTs } from '@kubb/plugin-ts'
import { pluginZod } from '@kubb/plugin-zod'

export default defineConfig({
  input: './petStore.yaml',
  output: { path: './src/gen', barrel: { type: 'named' } },
  plugins: [pluginTs({ output: { path: 'types', barrel: { type: 'all', nested: true } } }), pluginZod({ output: { path: 'zod', barrel: false } })],
})
```

> [!IMPORTANT]
> Your own `output` on a plugin replaces its default, barrel included. Set `barrel` in it, or the plugin falls back to the root `output.barrel`. A plugin writes a barrel only in directory mode, the default when its `output.path` has no file extension.

[`output.barrel`](/docs/5.x/reference/plugin-options#output-barrel) shows each export style and the `nested` and `namespace` fields.

## Read the spec from a git repository

For a spec in another repository, set `input` to `git+<repo>#<ref>:<path>`. Pin `<ref>` to a tag or commit so every run uses the same spec:

```typescript [kubb.config.ts]
import { defineConfig } from 'kubb/config'
import { pluginTs } from '@kubb/plugin-ts'

export default defineConfig({
  input: 'git+https://github.com/org/api.git#v2.1.0:specs/openapi.yaml',
  output: { path: './src/gen' },
  plugins: [pluginTs()],
})
```

Kubb runs `git` from the `PATH` with your credentials, so a private repository works with your credential helper or SSH key. In CI, give the job read access to that repository. [`input`](/docs/5.x/reference/configuration#input) has the full format.

## Limit what a spec may read {#security}

A spec can `$ref` other files and URLs, and by default `kubb generate` reads all of them. Add [`security`](/docs/5.x/reference/configuration#security) to limit that. Each row of the table below is a value for this `security` key:

```typescript [kubb.config.ts]
import { defineConfig } from 'kubb/config'
import { pluginTs } from '@kubb/plugin-ts'

export default defineConfig({
  input: './petStore.yaml',
  output: { path: './src/gen' },
  plugins: [pluginTs()],
  security: { read: { allow: ['../shared-schemas'] } }, // or another value from the table below
})
```

Once `security` is set, a `$ref` reads files inside your project and public hosts, and never a secret file such as `.env` or a key. The rules are the same on your machine, in CI, and on a Kubb Studio runner you host.

| To                                              | Set `security` to                                                                         | Effect                                                                                                                                                           |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Share schemas from a folder next to the project | `{ read: { allow: ['../shared-schemas'] } }`                                              | Files in the project stay readable, since `allow` adds to the project folder.                                                                                    |
| Read from an internal host                      | `{ net: { allow: ['specs.corp.internal'] } }`                                             | Kubb reaches a listed host on a private address too. Write `host`, `*.host` for subdomains, or `host:port`, such as `localhost:3000` for a spec on your machine. |
| Reach only the hosts you list                   | `{ net: { public: false, allow: ['specs.corp.internal', 'raw.githubusercontent.com'] } }` | `public: false` turns every other host off.                                                                                                                      |
| Run CI without a network                        | `{ net: process.env.CI ? false : {} }`                                                    | On a CI runner, Kubb reaches no host. Elsewhere the built-in rules apply.                                                                                        |
| Refuse a folder or a host                       | `{ read: { deny: ['fixtures/private/**'] }, net: { deny: ['*.example.org'] } }`           | A deny wins over every allow.                                                                                                                                    |
| Use the company proxy                           | `{ net: { proxy: true } }`                                                                | Requests go through `HTTP_PROXY` or `HTTPS_PROXY`. A host on `NO_PROXY` connects directly.                                                                       |

When a run fails with [`KUBB_ACCESS_REFUSED`](/docs/5.x/reference/diagnostics#kubb-access-refused), the message names the file or host and the rule that refused it. [Security](/docs/5.x/reference/security) lists every setting.

## Watch mode, several specifications, and scripts

| To                                         | Do this                                                                                                                                             |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Generate again when the local spec changes | Run `kubb generate --watch`. A URL or git input generates once. See [Watch mode details](/docs/5.x/reference/commands/generate#watch-mode-details). |
| Generate from several specs in one run     | Pass an array to `defineConfig`, each entry with its own plugins and output directory. A `name` per entry tells them apart in the CLI output.       |
| Drive Kubb from a script                   | Call [`createKubb`](/docs/5.x/reference/kit/engine#createkubb) to run builds or read diagnostics.                                                   |
| Fail CI on an invalid spec                 | Run [`kubb validate`](/docs/5.x/reference/commands/validate) before `kubb generate`.                                                                |
