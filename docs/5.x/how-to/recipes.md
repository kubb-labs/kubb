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

Each recipe is a complete `kubb.config.ts`. After [Installation](/docs/5.x/introduction/installation), replace `./petStore.yaml` with your spec, install the listed packages, and run `npx kubb generate`. The `kubb` tab installs each plugin with [`kubb add`](/docs/5.x/reference/commands/add) at the version the [extension registry](/extensions) pins. `kubb add` needs an existing `kubb.config.ts`, so run [`npx kubb init`](/docs/5.x/reference/commands/init) first if you have none.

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

Runtime validation with [Zod](https://zod.dev), plus [MSW](https://mswjs.io) request handlers backed by [Faker.js](https://fakerjs.dev) mock data.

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
- [`output.postGenerate`](/docs/5.x/reference/configuration#outputpostgenerate) runs shell commands after formatting and linting. The example runs a `typecheck` script, such as `"typecheck": "tsc --noEmit"` in `package.json`.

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

When you commit the generated files, [`kubb generate --check`](/docs/5.x/reference/commands/generate#check-mode) fails the pipeline if they no longer match the spec and the config. It writes nothing. `--diff` prints what would change.

When the job exits with code 1, run `npx kubb generate` and commit the result. Code 2 means the config or the generation failed. See [Exit codes](/docs/5.x/reference/commands/generate#exit-codes).

Commit [`kubb-lock.json`](/docs/5.x/reference/commands/generate#kubb-lock) next to the generated files. The check reads it to recognize formatted output, so the job needs no formatter or linter.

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
      - run: npx kubb generate --check --diff
```

```yaml [.gitlab-ci.yml]
kubb-check:
  image: node:22
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
  script:
    - npm ci
    - npx kubb generate --check --diff
```

::

To see which generated files changed against the base branch, publish a [Studio snapshot](/docs/5.x/integrations/ci) in the same pipeline.

## Keep generated diffs reviewable {#reviewable-diffs}

Mark the output and the lockfile as generated, so GitHub collapses them in pull requests. Use your `output.path` without a leading `./`:

```text [.gitattributes]
src/gen/** linguist-generated=true
kubb-lock.json linguist-generated=true
```

For a large spec, add [`group: { type: 'tag' }`](/docs/5.x/reference/plugin-options#group) to each plugin so a change stays in one folder. For one file per plugin, give `output.path` an extension, such as `pluginTs({ output: { path: 'types.ts' } })`.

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
> Your own `output` on a plugin replaces its default, barrel included. Set `barrel` in it, or the plugin falls back to the root `output.barrel`. A plugin writes a barrel only in directory mode, when its `output.path` has no file extension.

[`output.barrel`](/docs/5.x/reference/plugin-options#output-barrel) shows each export style and the `nested` and `namespace` fields.

## Read the spec from a git repository

When the spec lives in another repository, set `input` to `git+<repo>#<ref>:<path>`. Pin `<ref>` to a tag or commit so every run uses the same spec:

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

A spec can point at other files and URLs with `$ref`. By default `kubb generate` reads all of them. Add [`security`](/docs/5.x/reference/configuration#security) to limit that. Each recipe below is the `security` key of your config, so add it next to `input` and `plugins`:

```typescript [kubb.config.ts]
import { defineConfig } from 'kubb/config'
import { pluginTs } from '@kubb/plugin-ts'

export default defineConfig({
  input: './petStore.yaml',
  output: { path: './src/gen' },
  plugins: [pluginTs()],
  security: {
    // a recipe from this section
  },
})
```

Once `security` is set, a `$ref` reads files inside your project only, and never a secret file such as `.env` or a key. On a CI runner it reaches public hosts only. On your own machine it still reaches any host. The recipes open or close more.

### Share schemas from a folder next to the project

```typescript
security: {
  default: { read: ['../shared-schemas'] },
}
```

The list adds to the project folder, so files in the project stay readable.

### Read from an internal host

```typescript
security: {
  default: { net: { allow: ['specs.corp.internal'] } },
}
```

Kubb reaches the host on a private address too. Write `host`, `*.host` for subdomains, or `host:port`.

### Reach only the hosts you list

```typescript
security: {
  default: { net: ['specs.corp.internal', 'raw.githubusercontent.com'] },
}
```

A list for `net` turns every other host off, on your own machine too.

### Run CI without a network

```typescript
security: {
  ci: { net: false },
}
```

The `ci` set applies on a CI runner only. Your own machine keeps its network.

### Refuse a folder or a host

```typescript
security: {
  default: {
    read: { deny: ['fixtures/private/**'] },
    net: { deny: ['*.example.org'] },
  },
}
```

A deny wins over every allow.

### Use the company proxy in CI

```typescript
security: {
  ci: { net: { proxy: true } },
}
```

Requests go through `HTTP_PROXY` or `HTTPS_PROXY`. A host on `NO_PROXY` connects directly.

### Open more for a Kubb Studio agent

```typescript
security: {
  agent: {
    read: ['../contracts'],
    net: { allow: ['localhost:3000'] },
  },
}
```

The `agent` set applies to a [Kubb Studio](/docs/5.x/integrations/studio) agent you host. Studio cannot change it.

When a run fails with [`KUBB_ACCESS_REFUSED`](/docs/5.x/reference/diagnostics#kubb-access-refused), the message names the file or host and the rule that refused it. [Security](/docs/5.x/reference/security) lists every set and value.

## Watch mode, several specifications, and scripts

| To                                         | Do this                                                                                                                                             |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Generate again when the local spec changes | Run `kubb generate --watch`. A URL or git input generates once. See [Watch mode details](/docs/5.x/reference/commands/generate#watch-mode-details). |
| Generate from several specs in one run     | Pass an array to `defineConfig`, each entry with its own plugins and output directory. Set a `name` per entry to tell them apart in the CLI output. |
| Drive Kubb from a script                   | Call [`createKubb`](/docs/5.x/reference/kit/engine#createkubb) to run builds or read diagnostics.                                                   |
| Fail CI on an invalid spec                 | Run [`kubb validate`](/docs/5.x/reference/commands/validate) before `kubb generate`.                                                                |
