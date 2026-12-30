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

Each recipe edits the `kubb.config.ts` from [Installation](/docs/6.x/introduction/installation). Replace `./petStore.yaml` with your spec.

## Pick a stack

::tabs

:::tabs-item{label="React"}

Types, an Axios client, and [TanStack Query](https://tanstack.com/query) hooks:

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

::::code-group

```shell [kubb]
npx kubb add plugin-ts plugin-axios plugin-react-query
npm install axios react @tanstack/react-query
```

```shell [npm]
npm install -D kubb typescript @kubb/plugin-ts @kubb/plugin-axios @kubb/plugin-react-query
npm install axios react @tanstack/react-query
```

::::

:::

:::tabs-item{label="Vue"}

Types, an Axios client, and [TanStack Query](https://tanstack.com/query) composables:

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

::::code-group

```shell [kubb]
npx kubb add plugin-ts plugin-axios plugin-vue-query
npm install axios vue @tanstack/vue-query
```

```shell [npm]
npm install -D kubb typescript @kubb/plugin-ts @kubb/plugin-axios @kubb/plugin-vue-query
npm install axios vue @tanstack/vue-query
```

::::

:::

:::tabs-item{label="Validation and mocks"}

Types, [Zod](https://zod.dev) schemas, and [MSW](https://mswjs.io) handlers with [Faker.js](https://fakerjs.dev) mock data:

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

::::code-group

```shell [kubb]
npx kubb add plugin-ts plugin-zod plugin-faker plugin-msw
npm install zod msw @faker-js/faker
```

```shell [npm]
npm install -D kubb typescript @kubb/plugin-ts @kubb/plugin-zod @kubb/plugin-faker @kubb/plugin-msw
npm install zod msw @faker-js/faker
```

::::

:::

::

> [!CAUTION]
> With `clean: true`, Kubb empties `./src/gen` before it writes, so keep your own files elsewhere.

- [`kubb add`](/docs/6.x/reference/commands/add) installs the version the [registry](/extensions) pins, and edits `kubb.config.ts`. Without a config, run [`npx kubb init`](/docs/6.x/reference/commands/init) first.
- For the global `fetch`, replace `pluginAxios` with [`pluginFetch`](/extensions/kubb-labs/plugin-fetch).

## Format, lint, and run commands after generation

Install the tools, such as `npm install -D @biomejs/biome oxlint`, and name them in `output`:

```typescript [kubb.config.ts]
output: {
  path: './src/gen',
  format: 'biome',
  lint: 'oxlint',
  postGenerate: ['npm run typecheck'],
},
```

- `format` and `lint` take a tool name, or `'auto'` for the first one installed.
- [`postGenerate`](/docs/6.x/reference/configuration#outputpostgenerate) then runs your own commands, here a `typecheck` script such as `"typecheck": "tsc --noEmit"`.

## Check generated code in CI

When you commit the generated files, let CI generate them again and fail on a difference:

::code-group

```yaml [.github/workflows/kubb-check.yml]
on:
  pull_request:
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version: 24
      - run: npm ci
      - run: npx kubb generate
      - run: git add src/gen && git diff --cached --exit-code --stat
```

```yaml [.gitlab-ci.yml]
kubb-check:
  image: node:24
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
  script:
    - npm ci
    - npx kubb generate
    - git add src/gen && git diff --cached --exit-code --stat
```

::

- Replace `src/gen` with your `output.path`, and add [`shared.path`](/docs/6.x/reference/configuration#shared) when you set it.
- Keep `git add`, so the diff lists new files too.
- The job runs your formatter and linter, so list them in `package.json`.
- When the job fails, run `npx kubb generate` and commit the result.

To see which generated files changed against the base branch, publish a [Studio build](https://kubb.studio/docs/builds/publish-from-ci) in the same pipeline.

## Keep generated diffs reviewable {#reviewable-diffs}

Mark the output as generated, so GitHub collapses it in pull requests. Use your `output.path` without the leading `./`:

```text [.gitattributes]
src/gen/** linguist-generated=true
```

| To                                           | Do this                                                                                 |
| -------------------------------------------- | --------------------------------------------------------------------------------------- |
| Keep a change in one folder, in a large spec | Add [`group: { type: 'tag' }`](/docs/6.x/reference/plugin-options#group) to each plugin |
| Write one file per plugin                    | Give `output.path` an extension: `pluginTs({ output: { path: 'types.ts' } })`           |

## Add barrel files {#barrel-files}

A barrel is an `index.ts` that re-exports a folder. By default, [`@kubb/plugin-barrel`](/extensions/kubb-labs/plugin-barrel) writes a `{ type: 'named' }` barrel in each plugin folder, and none at the root. This config:

- Turns on the root barrel.
- Writes `export *` barrels for the TypeScript folder and its subfolders.
- Leaves the Zod files out.

```typescript [kubb.config.ts]
output: { path: './src/gen', barrel: { type: 'named' } },
plugins: [
  pluginTs({ output: { path: 'types', barrel: { type: 'all', nested: true } } }),
  pluginZod({ output: { path: 'zod', barrel: false } }),
],
```

> [!IMPORTANT]
> Your own `output` on a plugin replaces its default, barrel included. Set `barrel` in it, or the plugin falls back to the root `output.barrel`.

A plugin that writes a single file, such as `types.ts`, gets no barrel. [`output.barrel`](/docs/6.x/reference/plugin-options#output-barrel) has each export style and the `nested` and `namespace` fields.

## Read the spec from a git repository

Set `input` to `git+<repo>#<ref>:<path>`. Pin `<ref>` to a tag or commit, so every run uses the same spec:

```typescript [kubb.config.ts]
input: 'git+https://github.com/org/api.git#v2.1.0:specs/openapi.yaml',
```

- Kubb runs `git` from the `PATH` with your credentials, so a private repository works with your credential helper or SSH key.
- In CI, give the job read access to the repository.
- [`input`](/docs/6.x/reference/configuration#input) has the full format.

## Limit what a spec may read {#security}

A spec can `$ref` other files and URLs, and `kubb generate` reads all of them. When you do not trust a spec, limit the process:

::tabs

:::tabs-item{label="Limit files"}

Run Kubb with the [Node.js permission model](https://nodejs.org/api/permissions.html#permission-model). It then reads and writes only the project folder:

```shell [Terminal]
node --permission --allow-fs-read=. --allow-fs-write=. node_modules/kubb/bin/kubb.js generate
```

A `$ref` to another folder fails with [`KUBB_REF_NOT_FOUND`](/docs/6.x/reference/diagnostics#kubb-ref-not-found).

| When you use                                           | Add                                                                                                               |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| A monorepo                                             | `--allow-fs-read=<folder>` for the root folder that holds `node_modules`                                          |
| A formatter, a linter, `output.postGenerate`, or `git` | `--allow-child-process`                                                                                           |
| A git input                                            | Also read and write access to the temporary folder, such as `--allow-fs-read=/tmp --allow-fs-write=/tmp`          |
| A URL input on Node.js 26                              | `--allow-net`                                                                                                     |
| `kubb telemetry disable`                               | The variable [`KUBB_DISABLE_TELEMETRY=1`](/docs/6.x/reference/telemetry). Kubb cannot read the saved setting here |

> [!WARNING]
> These stay open:
>
> - A secret file inside the project, such as `.env`. A `$ref` can still read it.
> - The network on Node.js 24. Node.js 26 blocks it.
> - The commands Kubb starts with `--allow-child-process`. They get no limits.

:::

:::tabs-item{label="Limit files and hosts"}

Run Kubb in a container that holds only the project, with `--network none` or a firewall.

:::

::

[Security](/docs/6.x/reference/security) lists what a `$ref` may read without these limits.

## Watch mode, several specifications, and scripts

| To                                         | Do this                                                                                                                    |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Generate again when the local spec changes | Run [`kubb generate --watch`](/docs/6.x/reference/commands/generate#watch-mode-details). A URL or git input generates once |
| Generate from several specs in one run     | Pass an array to `defineConfig`, each entry with its own plugins and output directory                                      |
| Tell those specs apart in the CLI output   | Give each entry a `name`                                                                                                   |
| Drive Kubb from a script                   | Call [`createKubb`](/docs/6.x/reference/kit/engine#createkubb) to run builds or read diagnostics                           |
| Fail CI on an invalid spec                 | Run [`kubb validate`](/docs/6.x/reference/commands/validate) before `kubb generate`                                        |
