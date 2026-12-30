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

To learn with a sample spec first, follow [Generate your first client](/docs/6.x/tutorials/quickstart).

## Prerequisites

- [Node.js](https://nodejs.org/) 24.11 or later, or 26. Node.js 25 is not supported.
- TypeScript 5 or later, including TypeScript 7, to type-check the generated code.

> [!IMPORTANT]
> v6 is in beta. Add `@beta` to `kubb` and to every `@kubb/*` package. Without it you get the v5 version, and v5 plugins do not run on v6.

## Set up with the wizard

`kubb init` installs `kubb` and your chosen plugins, writes `kubb.config.ts`, adds a `generate` script if `package.json` has none, and runs Kubb once. It uses the package manager from `packageManager` or your lockfile, or npm.

::code-group{sync="package-manager"}

```shell [pnpm]
pnpm dlx kubb@beta init
```

```shell [npm]
npx kubb@beta init
```

```shell [yarn]
yarn dlx kubb@beta init
```

```shell [bun]
bunx kubb@beta init
```

::

[`kubb init`](/docs/6.x/reference/commands/init) lists its flags, such as `--yes` and `--plugins`.

## Install by hand

::steps{level="3"}

### Install Kubb and your plugins

Install `kubb` and one [plugin](/extensions/kind/plugins) per output:

:::code-group{sync="package-manager"}

```shell [pnpm]
pnpm add -D kubb@beta @kubb/plugin-ts@beta typescript
```

```shell [npm]
npm install -D kubb@beta @kubb/plugin-ts@beta typescript
```

```shell [yarn]
yarn add -D kubb@beta @kubb/plugin-ts@beta typescript
```

```shell [bun]
bun add -d kubb@beta @kubb/plugin-ts@beta typescript
```

:::

### Create the config

Write `kubb.config.ts` in the project root with your spec as `input`, an `output.path`, and your plugins, starting from [Pick a stack](/docs/6.x/how-to/recipes#pick-a-stack).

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
| [`kubb add plugin-zod`](/docs/6.x/reference/commands/add)       | Installs the plugin at its pinned version and adds it to the config      |
| [`kubb update`](/docs/6.x/reference/commands/update)            | Moves extensions to pinned versions, regenerates, and summarizes changes |
| [`kubb remove plugin-zod`](/docs/6.x/reference/commands/remove) | Removes and uninstalls the plugin                                        |
