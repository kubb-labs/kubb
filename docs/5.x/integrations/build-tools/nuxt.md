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

`kubb/nuxt` runs your `kubb.config.ts` once, in the client build, which runs before the server build. [Build tool plugins](/docs/5.x/integrations/build-tools) covers the `config` option and how the build runs Kubb.

> [!IMPORTANT]
> The module works with the Vite, webpack, and Rspack builders, and skips `nuxt dev`. Run `kubb generate` before you start the dev server.

::steps{level="2"}

## Install Kubb and your plugins

Follow [Installation](/docs/5.x/introduction/installation).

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
