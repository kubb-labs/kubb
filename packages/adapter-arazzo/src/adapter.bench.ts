import path from 'node:path'
import { test } from 'vitest'
import { adapterArazzo } from './adapter.ts'

const completeCheckoutPath = path.resolve(import.meta.dirname, '../mocks/workflows/complete-checkout.arazzo.yaml')

test('adapterArazzo.parse() performance / checkout bundle', async ({ bench }) => {
  await bench('complete-checkout bundle', async () => {
    const adapter = adapterArazzo()
    await adapter.parse({ type: 'path', path: completeCheckoutPath })
  }).run({ iterations: 5, warmupIterations: 1 })
})
