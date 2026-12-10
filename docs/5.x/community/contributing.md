---
layout: doc
title: Contribute to Kubb - Set up, test, and open a PR
description: Find where Kubb code lives, set up the core or plugins repository, pass the quality gates, and open a pull request.
outline:
  - 2
  - 3
order: 1
navigation:
  title: Contributing
  icon: i-iconoir-git-branch
---

# Contributing

Check open [issues](https://github.com/kubb-labs/kubb/issues) first, open one before an opinion-driven change, and ask on [Discord](https://discord.gg/shfBFeczrm) when stuck. Each repository's `CONTRIBUTING.md` has the full rules: [kubb](https://github.com/kubb-labs/kubb/blob/main/CONTRIBUTING.md) and [plugins](https://github.com/kubb-labs/plugins/blob/main/CONTRIBUTING.md).

## What lives where

| Repository                                                  | Holds                                           |
| ----------------------------------------------------------- | ----------------------------------------------- |
| [kubb-labs/kubb](https://github.com/kubb-labs/kubb)         | Core `kubb` and `@kubb/*` packages, `docs/`     |
| [kubb-labs/plugins](https://github.com/kubb-labs/plugins)   | Official `@kubb/plugin-*` packages, `examples/` |
| [kubb-labs/platform](https://github.com/kubb-labs/platform) | kubb.dev, its blog, and Kubb Studio             |

### Kubb core {#kubb-core}

| Path                                | Holds                                                         |
| ----------------------------------- | ------------------------------------------------------------- |
| `packages/kubb/`                    | Public APIs and `defineConfig`                                |
| `packages/core/`                    | Plugin runtime, build loop, `defineExtension`, `createKubb`   |
| `packages/kit/`                     | Toolkit behind `kubb/kit`                                     |
| `packages/ast/`                     | Universal AST and visitors                                    |
| `packages/adapter-oas/`             | OpenAPI 2.0 and 3.x adapter                                   |
| `packages/parser-ts/`, `parser-md/` | AST to TypeScript, TSX, and Markdown                          |
| `packages/plugin-barrel/`           | Barrel file plugin                                            |
| `packages/renderer-jsx/`            | JSX renderer                                                  |
| `packages/cli/`                     | The `kubb` CLI                                                |
| `packages/studio/`                  | Studio connection behind `kubb studio`                        |
| `packages/unplugin-kubb/`           | [Build tool integrations](/docs/5.x/integrations/build-tools) |

## Workflow

You need Node.js 22.22 or later, pnpm 11 or later (`corepack enable` gets the pinned version), and Git.

::steps{level="3"}

### Fork and clone {#_1-fork-and-clone}

```shell [Terminal]
gh repo fork kubb-labs/kubb --clone   # or kubb-labs/plugins
cd kubb
```

### Install dependencies {#_2-install-dependencies}

```shell [Terminal]
pnpm install
pnpm build   # rerun after changing package source
```

### Iterate {#_4-iterate}

```shell [Terminal]
pnpm -F @kubb/core start                                          # rebuild on change
pnpm vitest run --config ./configs/vitest.config.ts packages/core # test one package
```

Put tests next to their source, and list new test files in `configs/test-registry.json` with one sentence each.

### Add a changeset {#commits-and-changesets}

Run `pnpm changeset` when the change ships in a published package, including its `docs/` folder. Changes to `docs/5.x`, CI, and tests need none. Write [Conventional Commits](https://www.conventionalcommits.org/), such as `feat:`.

### Open a pull request {#opening-a-pull-request}

Target `main`, fill in the template, and link the issue.

::

## Quality gates

Run these before you push. CI runs them on code changes.

| Command                   | Checks                                | CI job                                       |
| ------------------------- | ------------------------------------- | -------------------------------------------- |
| `pnpm build`              | Every package builds                  | Build                                        |
| `pnpm typecheck`          | Types                                 | Typecheck                                    |
| `pnpm test`               | Vitest suites                         | Tests                                        |
| `pnpm lint`               | oxlint rules                          | Linting                                      |
| `pnpm test:registry`      | Registry entries match the test files | Linting                                      |
| `pnpm format`             | oxfmt formatting                      | autofix.ci                                   |
| `pnpm typecheck:examples` | Plugins only: examples type-check     | Typecheck                                    |
| `pnpm generate`           | Plugins only: regenerates examples    | Update generated examples, as a pull request |

## Write a plugin {#kubb-plugins}

| Kind      | Where                                        | How                                                                                                                                                                                                               |
| --------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Community | Your repository, on npm under a name you own | [Create](/docs/5.x/tutorials/creating-plugins) and [publish](/docs/5.x/how-to/publish-a-plugin) it, copying [`plugin-axios`](https://github.com/kubb-labs/plugins/tree/main/packages/plugin-axios)                |
| Official  | `@kubb/plugin-<name>` in kubb-labs/plugins   | [Open an issue](https://github.com/kubb-labs/plugins/issues/new/choose) to agree on scope and name, then follow [Adding a plugin](https://github.com/kubb-labs/plugins/blob/main/CONTRIBUTING.md#adding-a-plugin) |
