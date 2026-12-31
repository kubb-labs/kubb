import { describe, expect, it } from 'vitest'
import { createSchema } from './schema.ts'

describe('createSchema', () => {
  it('infers `primitive` when it is undefined', () => {
    expect(createSchema({ type: 'email', primitive: undefined }).primitive).toBe('string')
  })

  it('keeps the defaults of an object when they are undefined', () => {
    expect(createSchema({ type: 'object', properties: undefined, primitive: undefined })).toStrictEqual(createSchema({ type: 'object' }))
  })

  it('keeps a `primitive` that is set', () => {
    expect(createSchema({ type: 'integer', primitive: 'number' }).primitive).toBe('number')
  })
})
