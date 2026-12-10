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

[`openapi-import`](https://github.com/kubb-labs/openapi-import) lets you import a spec like a TypeScript module, with the output of every plugin in your `kubb.config.ts` and no generated files:

```ts
import { type Pet, petStatusEnum } from './petStore.openapi.yaml'
```

As a [TypeScript content mapper](https://github.com/microsoft/typescript-go/pull/4712), it lets `tsc` and your editor type-check the plugin output in place of the spec. Go to definition and hover jump from a type to its key in the spec, and renaming a schema type renames that key. Your bundler supplies the values at run time:

```mermaid
flowchart LR
  spec[petStore.openapi.yaml] --> mapper[openapi-import]
  spec --> plugin[unplugin-kubb]
  config[kubb.config.ts]:::core --> mapper
  config --> plugin
  mapper --> types[Types in tsc and editor]
  plugin --> values[Values at run time]
```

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

Add the mapper to `tsconfig.json`, and name the spec `<name>.openapi.yaml`:

```json [tsconfig.json]
{
  "compilerOptions": {
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "noEmit": true
  },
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

With npm, a bare `tsc` runs TypeScript 6, so call the binary from `typescript`. VS Code passes `--runExternalCode` only in trusted workspaces.

::

The [`openapi-import` README](https://github.com/kubb-labs/openapi-import#what-you-can-import) lists which type each schema and operation becomes.

## Choose the plugins

Without a `kubb.config.ts`, only `@kubb/plugin-ts` runs. To set plugin options or run other plugins, add a config and install each plugin it imports:

```shell [Terminal]
pnpm add -D @kubb/plugin-ts
```

```ts [kubb.config.ts]
import { pluginTs } from '@kubb/plugin-ts'
import { defineConfig } from 'kubb/config'

export default defineConfig({
  output: { path: './src/gen' },
  plugins: [pluginTs()],
})
```

- Put the config next to `tsconfig.json` or in a parent folder, and add its relative path to `include`, such as `./kubb.config.ts` or `../kubb.config.ts`. The mapper reloads the config when it changes.
- With several configs, a spec uses the one whose `input` is that spec, or else the first config without an `input`.

## Load the spec at run time

TypeScript does not emit the spec as JavaScript, so values such as `petStatusEnum` need a bundler. Add `kubb()` from any [build tool](/docs/5.x/integrations/build-tools) without a `config` option, so it reads the same `kubb.config.ts` as `tsc`:

```ts [vite.config.ts]
import kubb from 'kubb/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [kubb()],
})
```

The types and values then come from one import:

```ts [src/pets.ts]
import { type GetPetByIdPath, type GetPetByIdResponse, petStatusEnum } from '../petStore.openapi.yaml'

export async function getAvailablePet({ petId }: GetPetByIdPath): Promise<GetPetByIdResponse | undefined> {
  const response = await fetch(`https://petstore3.swagger.io/api/v3/pet/${petId}`)
  const pet: GetPetByIdResponse = await response.json()

  return pet.status === petStatusEnum.available ? pet : undefined
}
```

- The bundler needs a `kubb.config.ts`. Without one, the import fails with `Config is not set`, even though `tsc` falls back to `@kubb/plugin-ts`.
- A config with an `input` also writes the generated files at build time. Leave `input` out to import specs only.
- The bundler reads `kubb.config.ts` once, so restart it after a config change.

## Limits

- Code a plugin writes to a separate file, such as a bundled client runtime, is not included. Point imports like the client's `importPath` at a package.
- Files that `kubb.config.ts` imports are not watched. Restart the TypeScript server after you change them.
- A changed spec runs a full Kubb build: about 0.4 s for a 10 KB spec and 2.6 s for a 1.4 MB spec.

The [README](https://github.com/kubb-labs/openapi-import#limits) lists the editor and `$ref` limits, and [`examples/pet-store`](https://github.com/kubb-labs/openapi-import/tree/main/examples/pet-store) is a working setup.
