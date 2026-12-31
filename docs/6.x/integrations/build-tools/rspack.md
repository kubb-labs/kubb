---
layout: doc
title: Rspack plugin - Generate code from OpenAPI
description: Add the kubb/rspack plugin to rspack.config.ts so every Rspack build generates code from your API spec with the plugins in your kubb.config.ts.
outline: [2, 3]
order: 10
navigation:
  title: Rspack
  icon: i-iconoir-journal
---

# Generate code from your API spec with Rspack

`kubb/rspack` adds Kubb to Rspack. [Build tool plugins](/docs/6.x/integrations/build-tools) covers when Kubb runs, the options, and spec imports.

::steps{level="2"}

## Install Kubb and your plugins

Follow [Installation](/docs/6.x/introduction/installation).

## Add Kubb to `rspack.config.ts`

```typescript [rspack.config.ts]
import kubb from 'kubb/rspack'
import config from './kubb.config.ts'

export default {
  plugins: [kubb({ config })],
}
```

## Run the build

Run `rspack build`.

::
