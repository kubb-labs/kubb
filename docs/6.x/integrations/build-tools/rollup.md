---
layout: doc
title: Rollup plugin - Generate code from OpenAPI
description: Add the kubb/rollup plugin to rollup.config.ts so every Rollup build generates code from your API spec with the plugins in your kubb.config.ts.
outline: [2, 3]
order: 8
navigation:
  title: Rollup
  icon: i-simple-icons-rollupdotjs
---

# Generate code from your API spec with Rollup

`kubb/rollup` runs your `kubb.config.ts` once, before the Rollup build continues. [Build tool plugins](/docs/6.x/integrations/build-tools) covers the `config` option and how the build runs Kubb.

::steps{level="2"}

## Install Kubb and your plugins

Follow [Installation](/docs/6.x/introduction/installation). To compile `src/index.ts`, also add these dev dependencies:

- `@rollup/plugin-typescript` and `tslib`.
- `typescript@6`, because `@rollup/plugin-typescript` 12 fails to load with TypeScript 7.

## Add Kubb to `rollup.config.ts`

```typescript [rollup.config.ts]
import typescript from '@rollup/plugin-typescript'
import kubb from 'kubb/rollup'
import config from './kubb.config.ts'

export default {
  input: 'src/index.ts',
  plugins: [kubb({ config }), typescript()],
}
```

## Run the build

Run `rollup -c`. It finds `rollup.config.ts`, and Node.js runs its TypeScript.

::
