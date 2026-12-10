import path from 'node:path'
import { test } from 'vitest'
import { adapterArazzo } from './adapter.ts'

const walkInCheckInPath = path.resolve(import.meta.dirname, '../mocks/petcare/workflows/walk-in-check-in.arazzo.yaml')

test('adapterArazzo.parse() performance / petcare bundle', async ({ bench }) => {
  await bench('walk-in-check-in bundle', async () => {
    const adapter = adapterArazzo()
    await adapter.parse({ type: 'path', path: walkInCheckInPath })
  }).run({ iterations: 5, warmupIterations: 1 })
})
