---
layout: doc
title: Astro integration - Generate code from OpenAPI
description: Add the kubb/astro integration to astro.config.mjs so every Astro build generates code from your API spec with the plugins in your kubb.config.ts.
outline: [2, 3]
order: 14
navigation:
  title: Astro
  icon: i-simple-icons-astro
---

# Generate code from your API spec with Astro

`kubb/astro` runs your `kubb.config.ts` once, before `astro build` continues. [Build tool plugins](/docs/5.x/integrations/build-tools) covers the `config` option and how the build runs Kubb.

> [!IMPORTANT]
> The integration adds the Vite plugin to Astro, so Kubb runs on `astro build` only. Run `kubb generate` before `astro dev`.

::steps{level="2"}

## Install Kubb and your plugins

Follow [Installation](/docs/5.x/introduction/installation).

## Add Kubb to `astro.config.mjs`

```js [astro.config.mjs]
import { defineConfig } from 'astro/config'
import kubb from 'kubb/astro'
import config from './kubb.config'

export default defineConfig({
  integrations: [kubb({ config })],
})
```

## Run the build

Run `astro build`.

::
