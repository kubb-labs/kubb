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

`kubb/rollup` ships with `kubb` and generates code from your `kubb.config.ts` once, before the Rollup build continues.

::steps{level="2"}

## Install Kubb and your plugins

Follow [Installation](/docs/5.x/introduction/installation), and add `@rollup/plugin-typescript`, `tslib`, and `typescript` as dev dependencies to compile `src/index.ts` and `rollup.config.ts`.

## Add Kubb to `rollup.config.ts`

Pass one config object as `config`, not an array or a function:

```typescript [rollup.config.ts]
import typescript from '@rollup/plugin-typescript'
import kubb from 'kubb/rollup'
import config from './kubb.config.ts'

export default {
  input: 'src/index.ts',
  plugins: [kubb({ config }), typescript()],
}
```

Add `rollup.config.ts` to `include` in `tsconfig.json`, such as `"include": ["src/**/*", "rollup.config.ts"]`, so the TypeScript plugin compiles it.

## Run the build

Run `rollup -c rollup.config.ts --configPlugin typescript`. `--configPlugin typescript` compiles the config, since Rollup loads only `.js`, `.mjs`, and `.cjs` configs by default.

::

[How the build runs Kubb](/docs/5.x/integrations/build-tools#how-the-build-runs-kubb) covers defaults, failures, reports, and watch rebuilds.
