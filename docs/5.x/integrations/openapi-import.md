---
layout: doc
title: openapi-import - Import OpenAPI specs in TypeScript
description: Import a .openapi.yaml spec in TypeScript with openapi-import and get the types and enums your kubb.config.ts plugins generate, without generated files.
outline: [2, 3]
order: 15
navigation:
  title: openapi-import
  icon: i-simple-icons-typescript
---

# Import an OpenAPI spec in TypeScript with openapi-import

[`openapi-import`](https://github.com/kubb-labs/openapi-import) imports a spec as a module holding your plugins' output, without generated files:

```ts
import { type Pet, petStatusEnum } from './petStore.openapi.yaml'
```

As a [TypeScript content mapper](https://github.com/microsoft/typescript-go/pull/4712), it lets `tsc` and your editor type-check the output. Go to definition jumps to the spec key, and renaming a schema type renames it. Your [bundler](#load-the-spec-at-run-time) supplies the values at run time.

> [!WARNING]
> `openapi-import` is experimental. It needs TypeScript 7.1.0-beta or later with `--runExternalCode`.

::steps{level="2"}

## Install openapi-import

:::code-group{sync="package-manager"}

```shell [pnpm]
pnpm add -D kubb openapi-import typescript@beta
```

```shell [npm]
npm install -D kubb openapi-import typescript@beta
```

:::

## Register the content mapper {#register-the-extension}

Add the mapper to `tsconfig.json` and name the spec `<name>.openapi.yaml`:

```json [tsconfig.json]
{
  "compilerOptions": { "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true },
  "contentMappers": [{ "package": "openapi-import", "extensions": [".openapi.yaml", ".openapi.yml"] }],
  "include": ["./src/**/*"]
}
```

## Run the type check

:::code-group{sync="package-manager"}

```shell [pnpm]
pnpm tsc --noEmit --runExternalCode
```

```shell [npm]
node node_modules/typescript/bin/tsc --noEmit --runExternalCode
```

:::

With npm, a bare `tsc` runs TypeScript 6. VS Code passes `--runExternalCode` only in trusted workspaces.

::

The [README](https://github.com/kubb-labs/openapi-import#what-you-can-import) lists the type each schema and operation becomes.

## Choose the plugins

Without a `kubb.config.ts`, only `@kubb/plugin-ts` runs. To set options or add plugins, write a config and install its plugins:

```ts [kubb.config.ts]
import { pluginTs } from '@kubb/plugin-ts'
import { defineConfig } from 'kubb/config'

export default defineConfig({ output: { path: './src/gen' }, plugins: [pluginTs()] })
```

- Put the config beside `tsconfig.json` or above it, and add its path to `include`, such as `../kubb.config.ts`. It reloads on change.
- With several configs, a spec picks one as [a build tool import](/docs/5.x/integrations/build-tools#import-a-spec) does.

## Load the spec at run time

TypeScript does not emit the spec as JavaScript, so values such as `petStatusEnum` need a bundler. Add `kubb()` from any [build tool](/docs/5.x/integrations/build-tools), such as `kubb/vite`, without a `config` option, so it reads the same `kubb.config.ts` as `tsc`.

- The bundler needs a `kubb.config.ts`, or the import fails with `Config is not set`, though `tsc` falls back to `@kubb/plugin-ts`.
- A config with an `input` also writes files at build time. Leave `input` out to only import specs.
- The bundler reads `kubb.config.ts` once, so restart it after changes.

## Limits

- Code a plugin writes to a separate file, such as a client runtime, is left out. Point imports like the client's `importPath` at a package.
- Files that `kubb.config.ts` imports are not watched, so restart the TypeScript server after changing them.
- A changed spec runs a full Kubb build: about 0.4 s for 10 KB and 2.6 s for 1.4 MB.

The [README](https://github.com/kubb-labs/openapi-import#limits) lists editor and `$ref` limits, and [`examples/pet-store`](https://github.com/kubb-labs/openapi-import/tree/main/examples/pet-store) is a working setup.
