---
layout: doc
title: Create a Kubb plugin - Write and test a template
description: Build a Kubb plugin that writes the method and path of one API operation to a file, then test its output in memory with createKubb and Vitest.
outline:
  - 2
  - 3
order: 2
navigation:
  title: Create a plugin
  icon: i-iconoir-ev-plug
---

# Create a Kubb plugin

The plugin writes each operation's method and path to a file. You need npm, a Node.js version from [Prerequisites](/docs/5.x/introduction/installation#prerequisites), and some TypeScript.

::steps{level="2"}

## Create a project {#_1-create-a-project}

```shell [Terminal]
mkdir kubb-first-plugin && cd kubb-first-plugin
npm init -y
npm pkg set type=module
npm install -D kubb typescript @types/node vitest
mkdir src
```

## Add the spec {#_2-add-the-specification}

Create `petStore.yaml`:

```yaml [petStore.yaml]
openapi: 3.0.3
info:
  title: Pets
  version: 1.0.0
paths:
  /pets:
    get:
      operationId: listPets
      responses:
        '200':
          description: OK
```

## Create the plugin {#_3-create-the-plugin}

`setup` gets the user's options and the [setup context](/docs/5.x/reference/kit/plugins#setup-context) as `ctx`. Register a resolver with `ctx.setResolver` and a template with `ctx.addTemplate`, then return the options:

```typescript [src/plugin.ts]
import { ast, createResolver, defineExtension, defineTemplate } from 'kubb/kit'

const resolver = createResolver({ pluginName: 'plugin-example' })

const operationComment = defineTemplate({
  kind: 'Operation',
  render(node, ctx) {
    const name = ctx.resolver.name(node.operationId)
    return [
      ast.factory.createFile({
        baseName: `${name}.ts`,
        path: `${ctx.root}/${name}.ts`,
        sources: [
          ast.factory.createSource({
            nodes: [ast.factory.createText(`// ${node.method} ${node.path}\n`)],
          }),
        ],
      }),
    ]
  },
})

export const pluginExample = defineExtension({
  kind: 'plugin',
  meta: { name: 'plugin-example', version: '1.0.0' },
  setup(options, ctx) {
    ctx.setResolver(resolver)
    ctx.addTemplate(operationComment)
    return options
  },
})
```

Kubb calls `render` once per operation, with the template context as `ctx`. The resolver turns the `operationId` into the file name.

## Generate {#_4-generate}

Register the plugin:

```typescript [kubb.config.ts]
import { defineConfig } from 'kubb/config'
import { pluginExample } from './src/plugin'

export default defineConfig({
  input: './petStore.yaml',
  output: { path: './src/gen' },
  plugins: [pluginExample()],
})
```

```shell [Terminal]
npx kubb generate
```

`src/gen/listPets.ts` now holds `// GET /pets`.

## Test the output {#_5-test-the-output}

`createKubb` runs the build in memory with the defaults of `defineConfig`:

```typescript [src/plugin.test.ts]
import { expect, it } from 'vitest'
import { createKubb } from 'kubb'
import { memoryStorage } from 'kubb/kit'
import { pluginExample } from './plugin'

it('emits an operation comment', async () => {
  const { files, storage } = await createKubb({
    input: './petStore.yaml',
    output: { path: './gen' },
    storage: memoryStorage(),
    plugins: [pluginExample()],
  }).build()

  const file = files.find((file) => file.baseName === 'listPets.ts')
  expect(await storage.readItem(file!.path)).toContain('/pets')
})
```

```shell [Terminal]
npx vitest run src/plugin.test.ts
```

Vitest reports one passing test, and no file touches the disk.

::

## Continue

::card-group

:::card{title="Template reference" icon="i-iconoir-code" to="/docs/5.x/reference/kit/templates"}
:::

:::card{title="Publish a plugin" icon="i-iconoir-upload" to="/docs/5.x/how-to/publish-a-plugin"}
:::

::
