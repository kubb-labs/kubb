---
layout: doc
title: Farm plugin - Generate code from OpenAPI
description: Add the kubb/farm plugin to farm.config.ts so every Farm build generates code from your API spec with the plugins in your kubb.config.ts.
outline: [2, 3]
order: 12
navigation:
  title: Farm
  icon: i-iconoir-light-bulb
---

# Generate code from your API spec with Farm

`kubb/farm` adds Kubb to Farm. [Build tool plugins](/docs/6.x/integrations/build-tools) covers when Kubb runs, the options, and spec imports.

::steps{level="2"}

## Install Kubb and your plugins

Follow [Installation](/docs/6.x/introduction/installation).

## Add Kubb to `farm.config.ts`

```typescript [farm.config.ts]
import { defineConfig } from '@farmfe/core'
import kubb from 'kubb/farm'
import config from './kubb.config'

export default defineConfig({
  plugins: [kubb({ config })],
})
```

## Run the build

Run `farm build`.

::
