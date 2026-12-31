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

`kubb/nuxt` adds Kubb to Nuxt. It works with Nuxt 3, 4, and 5, and with the Vite, webpack, and Rspack builders. [Build tool plugins](/docs/6.x/integrations/build-tools) covers when Kubb runs, the options, and spec imports.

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

Run `nuxt build` or `nuxt dev`.

::
