import { createRefs, type SchemaObject } from '@kubb/schema-json'
import { describe, expect, it } from 'vitest'
import { toEventSchema } from './event-stream.ts'

describe('toEventSchema', () => {
  it('keeps a boolean member of an event union', () => {
    const refs = createRefs({ document: { components: { schemas: {} } } })
    const event = { type: 'object', properties: { event: { const: 'ping' } } }
    const schema = { oneOf: [event, true] } as SchemaObject

    expect(toEventSchema(schema, refs)).toEqual({ oneOf: [event, true] })
  })
})
