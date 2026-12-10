# Arazzo

The Arazzo adapter reads an Arazzo 1.0 or 1.1 workflow specification, resolves its referenced OpenAPI descriptions and nested Arazzo workflows, and converts workflow inputs, outputs, and resolved step metadata into the AST that Kubb plugins generate code from.

- It delegates OpenAPI `sourceDescriptions` and JSON Schema `inputs` conversion to [`@kubb/adapter-oas`](https://kubb.dev/extensions/kubb-labs/adapter-oas).
- It infers static types for workflow and step outputs from runtime expressions such as `$response.body#/id`, `$response.header.etag`, `$inputs.*`, `$outputs.*`, and `$steps.*.outputs.*`.
- It emits `<Workflow>Input` and `<Workflow>Output` schemas into `InputNode.schemas` and workflow operations with `x-kubb-arazzo` metadata into `InputNode.operations`.

## Setup

Pass `adapterArazzo()` as `adapter` in `defineConfig`:

```typescript [kubb.config.ts]
import { defineConfig } from 'kubb/config'
import { adapterArazzo } from '@kubb/adapter-arazzo'
import { pluginTs } from '@kubb/plugin-ts'

export default defineConfig({
  input: './workflows.arazzo.yaml',
  output: { path: './src/gen' },
  adapter: adapterArazzo(),
  plugins: [pluginTs()],
})
```

## Options worth knowing

| Option                                                                                        | Default      | What it does                                                                                |
| --------------------------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------- |
| [`validate`](https://kubb.dev/extensions/kubb-labs/adapter-arazzo/options#validate)           | `false`      | `true` checks the Arazzo workflow structure while generating and reports warnings.          |
| [`dateType`](https://kubb.dev/extensions/kubb-labs/adapter-arazzo/options#datetype)           | `'string'`   | Types `date-time`, `date`, and `time` schemas as strings or as `Date` objects.              |
| [`integerType`](https://kubb.dev/extensions/kubb-labs/adapter-arazzo/options#integertype)     | `'bigint'`   | Types `int64` and `uint64` schemas as `bigint` or `number`.                                 |
| [`unknownType`](https://kubb.dev/extensions/kubb-labs/adapter-arazzo/options#unknowntype)     | `'unknown'`  | Fallback type for open schemas and expressions that cannot be inferred statically.          |
| [`enums`](https://kubb.dev/extensions/kubb-labs/adapter-arazzo/options#enums)                 | `'inline'`   | `'root'` lifts inline enums inside workflow inputs to top-level schemas.                    |
| [`discriminator`](https://kubb.dev/extensions/kubb-labs/adapter-arazzo/options#discriminator) | `'preserve'` | `'propagate'` writes discriminator literals into child schemas of referenced OpenAPI specs. |

Run [`kubb validate`](https://kubb.dev/docs/5.x/reference/commands/validate) to list every workflow and referenced OpenAPI spec error.

## Example

Given a `create-order.arazzo.yaml` workflow that creates a customer and opens an order against `orders.yaml`, the adapter emits `CreateCustomerAndOrderInput` and `CreateCustomerAndOrderOutput` schemas for `@kubb/plugin-ts`:

::code-group

```typescript [kubb.config.ts]
import { defineConfig } from 'kubb/config'
import { adapterArazzo } from '@kubb/adapter-arazzo'
import { pluginTs } from '@kubb/plugin-ts'

export default defineConfig({
  input: './create-order.arazzo.yaml',
  output: { path: './src/gen' },
  adapter: adapterArazzo({ integerType: 'number' }),
  plugins: [pluginTs()],
})
```

```typescript [src/gen/types/CreateCustomerAndOrder.ts]
export type CreateCustomerAndOrderInput = {
  customerName: string
  email: string
  loyaltyPoints: number
  item: string
}

export type CreateCustomerAndOrderOutput = {
  customerId: string
  orderId: string
  initialEtag: string
}
```

::
