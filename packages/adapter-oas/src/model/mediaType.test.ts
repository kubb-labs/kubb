import { describe, expect, it } from 'vitest'
import { createRefs } from '../refs.ts'
import type { Document, MediaTypeObject, SchemaObject } from '../types.ts'
import { getItemSchema, getItemShape, isEventStream, isStream } from './mediaType.ts'

function documentWith(openapi: string, schemas: Record<string, unknown> = {}): Document {
  return { openapi, info: { title: 'Streams', version: '1' }, paths: {}, components: { schemas } } as Document
}

describe('isStream', () => {
  it.each([
    { contentType: 'text/event-stream; charset=utf-8', mediaType: null, expected: true },
    { contentType: 'application/jsonl', mediaType: null, expected: true },
    { contentType: 'application/x-ndjson', mediaType: null, expected: true },
    { contentType: 'application/geo+json-seq', mediaType: null, expected: true },
    { contentType: 'text/plain+json-seq', mediaType: null, expected: false },
    { contentType: 'application/json', mediaType: null, expected: false },
    { contentType: 'application/json', mediaType: { itemSchema: { type: 'string' } }, expected: true },
  ])('reads $contentType as a stream: $expected', ({ contentType, mediaType, expected }) => {
    expect(isStream(contentType, mediaType as MediaTypeObject | null)).toBe(expected)
  })

  it('reads only text/event-stream as an event stream', () => {
    expect(isEventStream('text/event-stream;charset=utf-8')).toBe(true)
    expect(isEventStream('application/jsonl')).toBe(false)
  })
})

describe('getItemSchema', () => {
  const event = { type: 'object', properties: { data: { type: 'string' } } }

  it.each([
    { title: 'the schema of a 3.1 event stream', openapi: '3.1.0', mediaType: { schema: event }, expected: event },
    { title: 'nothing for the schema of a 3.2 event stream', openapi: '3.2.0', mediaType: { schema: event }, expected: null },
    { title: 'the itemSchema of a 3.2 event stream', openapi: '3.2.0', mediaType: { itemSchema: event }, expected: event },
  ])('returns $title', ({ openapi, mediaType, expected }) => {
    const document = documentWith(openapi)

    expect(getItemSchema({ contentType: 'text/event-stream', mediaType: mediaType as MediaTypeObject, refs: createRefs(document), document })).toStrictEqual(
      expected,
    )
  })

  it('returns nothing for a media type that is not a stream', () => {
    const document = documentWith('3.1.0')

    expect(getItemSchema({ contentType: 'application/json', mediaType: { schema: event } as MediaTypeObject, refs: createRefs(document), document })).toBeNull()
  })

  it('replaces a JSON data string with its contentSchema, and merges shared properties into inline members', () => {
    const document = documentWith('3.2.0')
    const contentSchema = { type: 'object', properties: { id: { type: 'integer' } } }
    const itemSchema = {
      properties: { id: { type: 'string' } },
      required: ['id'],
      oneOf: [
        { properties: { event: { const: 'created' }, data: { type: 'string', contentMediaType: 'application/json', contentSchema } } },
        { properties: { event: { const: 'deleted' }, data: { type: 'string' } } },
      ],
    }

    const result = getItemSchema({ contentType: 'text/event-stream', mediaType: { itemSchema } as MediaTypeObject, refs: createRefs(document), document })

    expect(result).toStrictEqual({
      oneOf: [
        { type: 'object', properties: { id: { type: 'string' }, event: { const: 'created' }, data: contentSchema }, required: ['id'] },
        { type: 'object', properties: { id: { type: 'string' }, event: { const: 'deleted' }, data: { type: 'string' } }, required: ['id'] },
      ],
    })
  })

  it('applies keywords next to a $ref to the referenced event, and keeps a plain $ref as it is', () => {
    const document = documentWith('3.2.0', { Event: { type: 'object', properties: { data: { type: 'string' } } } })
    const refs = createRefs(document)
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
  const refs = createRefs(document)

  it.each([
    { title: 'a schema with data', schema: { properties: { data: { type: 'string' } } }, expected: 'event' },
    { title: 'a schema with only SSE fields', schema: { properties: { event: { type: 'string' }, id: { type: 'string' } } }, expected: 'event' },
    { title: 'a payload that has its own event field', schema: { properties: { event: { type: 'string' }, planet: { type: 'string' } } }, expected: 'data' },
    { title: 'an allOf event behind a $ref', schema: { $ref: '#/components/schemas/Event' }, expected: 'event' },
    { title: 'a oneOf with one event member', schema: { oneOf: [{ type: 'string' }, { properties: { data: {} } }] }, expected: 'event' },
    { title: 'a $ref cycle', schema: { $ref: '#/components/schemas/Loop' }, expected: 'data' },
  ])('reads $title as $expected', ({ schema, expected }) => {
    expect(getItemShape(schema as SchemaObject, refs)).toBe(expected)
  })
})
