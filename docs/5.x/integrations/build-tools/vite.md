---
layout: doc
title: Vite plugin - Generate code from OpenAPI
description: Add the kubb/vite plugin to vite.config.ts so every Vite build generates code from your API spec with the plugins in your kubb.config.ts.
outline: [2, 3]
order: 6
navigation:
  title: Vite
  icon: i-simple-icons-vite
---

# Generate code from your API spec with Vite

`kubb/vite` runs your `kubb.config.ts` once, before `vite build` continues. [Build tool plugins](/docs/5.x/integrations/build-tools) covers the `config` option and how the build runs Kubb.

> [!IMPORTANT]
> Kubb runs on `vite build` only, not in the dev server. Run `kubb generate` before `vite dev`.

::steps{level="2"}

## Install Kubb and your plugins

Follow [Installation](/docs/5.x/introduction/installation).

## Add Kubb to `vite.config.ts`

```typescript [vite.config.ts]
import kubb from 'kubb/vite'
import { defineConfig } from 'vite'
import config from './kubb.config.ts'

export default defineConfig({
  plugins: [kubb({ config })],
})
```

## Run the build

Run `vite build`.

::
