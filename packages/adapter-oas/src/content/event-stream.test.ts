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

  it('gives a true member the shared properties of the union', () => {
    const refs = createRefs({ document: { components: { schemas: {} } } })
    const shared = { properties: { data: { type: 'string' } }, required: ['data'] }
    const schema = { ...shared, anyOf: [{}, true] } as SchemaObject

    const event = toEventSchema(schema, refs)
    const members = 'anyOf' in event ? (event.anyOf ?? []) : []

    expect(members).toHaveLength(2)
    expect(members[1]).toEqual(members[0])
    expect(members[1]).toMatchObject(shared)
  })
})
