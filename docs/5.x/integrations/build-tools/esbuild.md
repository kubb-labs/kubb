---
layout: doc
title: esbuild plugin - Generate code from OpenAPI
description: Add the kubb/esbuild plugin to build.ts so every esbuild build generates code from your API spec with the plugins in your kubb.config.ts.
outline: [2, 3]
order: 11
navigation:
  title: esbuild
  icon: i-simple-icons-esbuild
---

# Generate code from your API spec with esbuild

`kubb/esbuild` runs your `kubb.config.ts` once, before the esbuild build continues. [Build tool plugins](/docs/5.x/integrations/build-tools) covers the `config` option and how the build runs Kubb.

::steps{level="2"}

## Install Kubb and your plugins

Follow [Installation](/docs/5.x/introduction/installation).

## Add Kubb to `build.ts`

```typescript [build.ts]
import { build } from 'esbuild'
import kubb from 'kubb/esbuild'
import config from './kubb.config.ts'

await build({
  entryPoints: ['src/index.ts'],
  bundle: true,
  outfile: 'dist/bundle.js',
  plugins: [kubb({ config })],
})
```

## Run the build

Run your build script, such as `node build.ts`.

::
