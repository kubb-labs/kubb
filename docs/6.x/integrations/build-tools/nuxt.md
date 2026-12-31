---
layout: doc
title: Nuxt module - Generate code from OpenAPI
description: Add the kubb/nuxt module to nuxt.config.ts so nuxt build and nuxt dev generate code from your API spec with the plugins in your kubb.config.ts.
outline: [2, 3]
order: 13
navigation:
  title: Nuxt
  icon: i-simple-icons-nuxt
---

# Generate code from your API spec with Nuxt

`kubb/nuxt` runs your `kubb.config.ts` once, before the builds of `nuxt build` and `nuxt dev` start. It works with Nuxt 3, 4, and 5, and with the Vite, webpack, and Rspack builders. [Build tool plugins](/docs/6.x/integrations/build-tools) covers the `config` option and how the build runs Kubb.

> [!IMPORTANT]
> `nuxt dev` generates once, when it starts. Restart it after you change the spec or the config.

Without `config`, the module looks for `kubb.config.ts` from the root of the Nuxt app. You can [import a spec as a module](/docs/6.x/integrations/build-tools#import-a-spec) in the app and in Nitro code such as `server/api`, in a build and in `nuxt dev`.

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
