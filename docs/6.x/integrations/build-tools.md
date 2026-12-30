---
layout: doc
title: Build tool plugins - Generate code during a build
description: Run your kubb.config.ts from Vite, webpack, Rollup, Rolldown, Rspack, esbuild, Farm, Nuxt, or Astro with unplugin-kubb to generate code on every build.
outline: [2, 3]
order: 5
navigation:
  title: Build tools
  icon: i-iconoir-hammer
---

# Build tool plugins

`unplugin-kubb` ships with `kubb` and runs your `kubb.config.ts` when a build starts.

| Tool                                                    | Import          | Config file          |
| ------------------------------------------------------- | --------------- | -------------------- |
| [Vite](/docs/6.x/integrations/build-tools/vite)         | `kubb/vite`     | `vite.config.ts`     |
| [webpack](/docs/6.x/integrations/build-tools/webpack)   | `kubb/webpack`  | `webpack.config.ts`  |
| [Rspack](/docs/6.x/integrations/build-tools/rspack)     | `kubb/rspack`   | `rspack.config.ts`   |
| [Rollup](/docs/6.x/integrations/build-tools/rollup)     | `kubb/rollup`   | `rollup.config.ts`   |
| [Rolldown](/docs/6.x/integrations/build-tools/rolldown) | `kubb/rolldown` | `rolldown.config.ts` |
| [esbuild](/docs/6.x/integrations/build-tools/esbuild)   | `kubb/esbuild`  | `build.ts`           |
| [Farm](/docs/6.x/integrations/build-tools/farm)         | `kubb/farm`     | `farm.config.ts`     |
| [Nuxt](/docs/6.x/integrations/build-tools/nuxt)         | `kubb/nuxt`     | `nuxt.config.ts`     |
| [Astro](/docs/6.x/integrations/build-tools/astro)       | `kubb/astro`    | `astro.config.mjs`   |

> [!IMPORTANT]
> Kubb does not run in the Vite, Nuxt, or Astro dev server. Run `kubb generate` before starting one.

## The `config` option

::field-group

:::field{name="config" type="UserConfig"}
One config object, not an array or a function. Without it, the plugin loads `kubb.config.ts` like the CLI and builds each config that has an `input`.
:::

::

## How the build runs Kubb

- It applies the `defineConfig` [defaults](/docs/6.x/reference/configuration#defaults) and runs `output.format`, `lint`, and `postGenerate`.
- It prints the summary of each config.
- Watch rebuilds reuse the first output, so restart after changing the spec or config.
- A Kubb failure fails the build.

## Import a spec as a module {#import-a-spec}

Importing a config's `input` or any `*.openapi.yaml`/`.yml` file returns every plugin's output as one module, without files, even in the Vite dev server.

- It uses the config whose `input` is that spec, else the first config without `input`.
- Code a plugin writes to a separate file, such as a client runtime, is excluded. The module still imports it, so the build fails with a client plugin such as `@kubb/plugin-axios`. Set that plugin's `importPath` to a module that holds the runtime.
- `kubb/nuxt` loads a spec only in the client build. The import fails in `nuxt dev`, and in `nuxt build` without `ssr: false`.
- An `input` file loads whatever its name, such as `api.openapi.json`, but [openapi-import](/docs/6.x/integrations/openapi-import) cannot type a `.json` import.
