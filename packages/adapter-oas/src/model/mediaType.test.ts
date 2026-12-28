import { createRefs, type SchemaObject } from '@kubb/schema-json'
import { describe, expect, it } from 'vitest'
import type { Document, MediaTypeObject } from '../types.ts'
import { getItemShape } from './eventStream.ts'
import { getItemSchema, isStream } from './mediaType.ts'

function documentWith(openapi: string, schemas: Record<string, unknown> = {}): Document {
  return { openapi, info: { title: 'Streams', version: '1' }, paths: {}, components: { schemas } } as Document
}

describe('isStream', () => {
  it.each([
    { contentType: 'text/event-stream; charset=utf-8', mediaType: null, expected: true },
    { contentType: 'application/x-ndjson', mediaType: null, expected: true },
    { contentType: 'application/geo+json-seq', mediaType: null, expected: true },
    { contentType: 'text/plain+json-seq', mediaType: null, expected: false },
    { contentType: 'application/json', mediaType: { itemSchema: { type: 'string' } }, expected: true },
  ])('reads $contentType as a stream: $expected', ({ contentType, mediaType, expected }) => {
    expect(isStream(contentType, mediaType as MediaTypeObject | null)).toBe(expected)
  })
})

describe('getItemSchema', () => {
  it('applies keywords next to a $ref to the referenced event, and keeps a plain $ref as it is', () => {
    const document = documentWith('3.2.0', { Event: { type: 'object', properties: { data: { type: 'string' } } } })
    const refs = createRefs({ document })
    const read = (itemSchema: unknown) => getItemSchema({ contentType: 'text/event-stream', mediaType: { itemSchema } as MediaTypeObject, refs, document })

    expect(read({ $ref: '#/components/schemas/Event', description: 'An event' })).toStrictEqual({ $ref: '#/components/schemas/Event', description: 'An event' })
    expect(read({ $ref: '#/components/schemas/Event', required: ['data'] })).toStrictEqual({
      type: 'object',
      properties: { data: { type: 'string' } },
      required: ['data'],
    })
  })
})

describe('getItemShape', () => {
  const document = documentWith('3.2.0', {
    Base: { properties: { id: { type: 'string' } } },
    Event: { allOf: [{ $ref: '#/components/schemas/Base' }, { properties: { data: { type: 'string' } } }] },
    Loop: { allOf: [{ $ref: '#/components/schemas/Loop' }] },
  })
  const refs = createRefs({ document })

  it.each([
    { title: 'an allOf event behind a $ref', schema: { $ref: '#/components/schemas/Event' }, expected: 'event' },
    { title: 'a $ref cycle', schema: { $ref: '#/components/schemas/Loop' }, expected: 'data' },
  ])('reads $title as $expected', ({ schema, expected }) => {
    expect(getItemShape(schema as SchemaObject, refs)).toBe(expected)
  })
})
