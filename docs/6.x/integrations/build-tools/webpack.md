---
layout: doc
title: webpack plugin - Generate code from OpenAPI
description: Add the kubb/webpack plugin to webpack.config.ts so every webpack build generates code from your API spec with the plugins in your kubb.config.ts.
outline: [2, 3]
order: 7
navigation:
  title: webpack
  icon: i-simple-icons-webpack
---

# Generate code from your API spec with webpack

`kubb/webpack` adds Kubb to webpack. [Build tool plugins](/docs/6.x/integrations/build-tools) covers when Kubb runs, the options, and spec imports.

::steps{level="2"}

## Install Kubb and your plugins

Follow [Installation](/docs/6.x/introduction/installation).

## Add Kubb to `webpack.config.ts`

```typescript [webpack.config.ts]
import kubb from 'kubb/webpack'
import config from './kubb.config.ts'

export default {
  plugins: [kubb({ config })],
}
```

## Run the build

Run `webpack`.

::
