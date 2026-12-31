import { describe, expect, it } from 'vitest'
import { createOperation } from './operation.ts'

describe('createOperation', () => {
  it('keeps the empty lists when a list is passed as undefined', () => {
    const operation = createOperation({ operationId: 'getPet', method: 'GET', path: '/pets', tags: undefined, parameters: undefined, responses: undefined })

    expect(operation.tags).toStrictEqual([])
    expect(operation.parameters).toStrictEqual([])
    expect(operation.responses).toStrictEqual([])
  })
})
