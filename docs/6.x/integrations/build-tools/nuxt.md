---
layout: doc
title: Nuxt module - Generate code from OpenAPI
description: Add the kubb/nuxt module to nuxt.config.ts so every Nuxt build generates code from your API spec with the plugins in your kubb.config.ts.
outline: [2, 3]
order: 13
navigation:
  title: Nuxt
  icon: i-simple-icons-nuxt
---

# Generate code from your API spec with Nuxt

`kubb/nuxt` runs your `kubb.config.ts` once, in the client build, before the server build. It works with the Vite, webpack, and Rspack builders. [Build tool plugins](/docs/6.x/integrations/build-tools) covers the `config` option and how the build runs Kubb.

> [!IMPORTANT]
> The module does not generate in `nuxt dev`. Run `kubb generate` before you start the dev server.

Without `config`, the module looks for `kubb.config.ts` from the root of the Nuxt app. You can [import a spec as a module](/docs/6.x/integrations/build-tools#import-a-spec) in the Vue client and server builds and in `nuxt dev`, but not in Nitro code such as `server/api`.

::steps{level="2"}

## Install Kubb and your plugins

Follow [Installation](/docs/6.x/introduction/installation).

## Add Kubb to `nuxt.config.ts`

```typescript [nuxt.config.ts]
import config from './kubb.config'

export default defineNuxtConfig({
  modules: [['kubb/nuxt', { config }]],
})
```

## Run the build

Run `nuxt build`.

::
