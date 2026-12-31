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

- [Node.js](https://nodejs.org/) 24 or later. On Node.js 26, use 26.15.1 or later: the Kubb CLI does not run on 26.0.0 to 26.15.0, which have CVE-2026-143945.
- TypeScript 5 or later, including TypeScript 7, to type-check the generated code.
- macOS, Linux, or Windows on x64 or arm64. Kubb's parser ships a binary for these. On another platform, also install `@yuku-toolchain/wasm`, in the version the error message names.

> [!IMPORTANT]
> v6 is in beta. Without `@beta`, these commands install v5.

## Set up with the wizard

`kubb init` sets up the project:

1. Installs `kubb` and your chosen plugins, with the package manager from `packageManager` or your lockfile, or npm.
2. Writes `kubb.config.ts`.
3. Adds a `generate` script if `package.json` has none.
4. Runs Kubb once.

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
pnpm add -D kubb@beta @kubb/plugin-ts typescript
```

```shell [npm]
npm install -D kubb@beta @kubb/plugin-ts typescript
```

```shell [yarn]
yarn add -D kubb@beta @kubb/plugin-ts typescript
```

```shell [bun]
bun add -d kubb@beta @kubb/plugin-ts typescript
```

:::

### Create the config

Write `kubb.config.ts` in the project root, starting from [Pick a stack](/docs/6.x/how-to/recipes#pick-a-stack). Set `input` to your spec, and add an `output.path` and your plugins.

### Generate

Run `npx kubb generate` or `pnpm exec kubb generate`. Kubb writes to `output.path`.

::

## Install runtime libraries

> [!IMPORTANT]
> Install the libraries your generated code imports, listed on each plugin page.

- `kubb init`, `kubb add`, and `kubb update` install those in a plugin's manifest, such as `axios`. Add the rest by hand, such as `react`.
- After a manual install, add all of them.

## Add plugins later

Manage [registry](/extensions) extensions once `kubb.config.ts` exists:

| Command                                                         | What it does                                                                 |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| [`kubb add plugin-zod`](/docs/6.x/reference/commands/add)       | Installs the plugin at its pinned version and adds it to the config          |
| [`kubb update`](/docs/6.x/reference/commands/update)            | Moves extensions to their pinned versions. Run `npx kubb generate` afterward |
| [`kubb remove plugin-zod`](/docs/6.x/reference/commands/remove) | Removes and uninstalls the plugin                                            |
