---
layout: doc
title: Install Kubb with npm, pnpm, Yarn, or Bun
description: Set up Kubb in an existing project with the kubb init wizard or by hand with npm, pnpm, Yarn, or Bun, verify the version, and add plugins later with kubb add.
outline: [2, 3]
order: 1
navigation:
  title: Installation
  icon: i-iconoir-download
---

# Install Kubb with npm, pnpm, Yarn, or Bun

To learn with a sample spec first, follow [Generate your first client](/docs/5.x/tutorials/quickstart).

## Prerequisites

- [Node.js](https://nodejs.org/) 22.22 or later.
- TypeScript 5 or later, including TypeScript 7, to type-check the generated code.

## Set up with the wizard

`kubb init` installs `kubb` and your chosen plugins, writes `kubb.config.ts`, adds a `generate` script if `package.json` has none, and runs Kubb once. It uses the package manager from `packageManager` or your lockfile, or npm.

::code-group{sync="package-manager"}

```shell [pnpm]
pnpm dlx kubb init
```

```shell [npm]
npx kubb init
```

```shell [yarn]
yarn dlx kubb init
```

```shell [bun]
bunx kubb init
```

::

[`kubb init`](/docs/5.x/reference/commands/init) lists its flags, such as `--yes` and `--plugins`.

## Install by hand

::steps{level="3"}

### Install Kubb and your plugins

Install `kubb` and one [plugin](/extensions/kind/plugins) per output:

:::code-group{sync="package-manager"}

```shell [pnpm]
pnpm add -D kubb @kubb/plugin-ts typescript
```

```shell [npm]
npm install -D kubb @kubb/plugin-ts typescript
```

```shell [yarn]
yarn add -D kubb @kubb/plugin-ts typescript
```

```shell [bun]
bun add -d kubb @kubb/plugin-ts typescript
```

:::

### Create the config

Write `kubb.config.ts` in the project root with your spec as `input`, an `output.path`, and your plugins, starting from [Pick a stack](/docs/5.x/how-to/recipes#pick-a-stack).

### Generate

Run `npx kubb generate` or `pnpm exec kubb generate`. Kubb writes to `output.path`.

::

## Install runtime libraries

> [!IMPORTANT]
> Install the libraries your generated code imports, listed on each plugin page. `kubb init`, `kubb add`, and `kubb update` install those in a plugin's manifest, such as `axios`. Add the rest, such as `react`, by hand, or all of them after a manual install.

## Add plugins later

Manage [registry](/extensions) extensions once `kubb.config.ts` exists:

| Command                                                         | What it does                                                             |
| --------------------------------------------------------------- | ------------------------------------------------------------------------ |
| [`kubb add plugin-zod`](/docs/5.x/reference/commands/add)       | Installs the plugin at its pinned version and adds it to the config      |
| [`kubb search zod`](/docs/5.x/reference/commands/search)        | Searches the registry                                                    |
| [`kubb list`](/docs/5.x/reference/commands/list)                | Lists installed extensions and available updates                         |
| [`kubb update`](/docs/5.x/reference/commands/update)            | Moves extensions to pinned versions, regenerates, and summarizes changes |
| [`kubb remove plugin-zod`](/docs/5.x/reference/commands/remove) | Removes and uninstalls the plugin                                        |
