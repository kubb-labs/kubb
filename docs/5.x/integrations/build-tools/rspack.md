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

`kubb/rspack` runs your `kubb.config.ts` once, before `rspack build` continues. [Build tool plugins](/docs/5.x/integrations/build-tools) covers the `config` option and how the build runs Kubb.

::steps{level="2"}

## Install Kubb and your plugins

Follow [Installation](/docs/5.x/introduction/installation).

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
