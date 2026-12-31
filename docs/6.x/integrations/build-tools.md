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

:::field{name="cwd" type="string"}
The folder the lookup of `kubb.config.ts` starts from, when `config` is not set. It defaults to the current working directory, and `kubb/nuxt` sets it to the root of the Nuxt app.
:::

::

## How the build runs Kubb

- It applies the `defineConfig` [defaults](/docs/6.x/reference/configuration#defaults) and runs `output.format`, `lint`, and `postGenerate`.
- It prints the summary of each config.
- Watch rebuilds reuse the first output, so restart after changing the spec or config.
- A Kubb failure fails the build.

## Import a spec as a module {#import-a-spec}

Importing a spec returns every plugin's output as one module, without files, even in the Vite and Nuxt dev servers. In watch mode, a change to a file the spec refers to with `$ref` reloads the module. You can import:

- A config's `input` file, whatever its name, such as `api.openapi.json`. [openapi-import](/docs/6.x/integrations/openapi-import) cannot type a `.json` import.
- Any `*.openapi.yaml` or `*.openapi.yml` file.

It uses the config whose `input` is that spec, or else the first config without `input`.

> [!WARNING]
> The import fails with:
>
> - A plugin whose code imports a separate file, such as the client runtime of `@kubb/plugin-axios`. The module leaves that file out. Set the plugin's `importPath` to a module that holds the runtime.
> - `kubb/nuxt` in Nitro code, such as `server/api`. It loads a spec in the Vue client and server builds and in `nuxt dev`.
