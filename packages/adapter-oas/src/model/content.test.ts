import { ast } from '@kubb/kit'
import { describe, expect, it } from 'vitest'
import { createRefs } from '../refs.ts'
import type { Document, SchemaObject } from '../types.ts'
import { type ContentMap, getEncodingFields, getExamples, parseContentEntry, pickStyleFields } from './content.ts'

const document = {
  openapi: '3.2.0',
  info: { title: 'Content', version: '1' },
  paths: {},
  components: {
    schemas: {
      Pet: {
        type: 'object',
        properties: { id: { type: 'integer', readOnly: true }, name: { type: 'string' }, secret: { type: 'string', writeOnly: true } },
      },
    },
    examples: { Rex: { summary: 'A dog', value: { name: 'Rex' } } },
    mediaTypes: { PetJson: { schema: { $ref: '#/components/schemas/Pet' } } },
  },
} as unknown as Document
const refs = createRefs(document)

// Records the schema each entry hands to `parse`.
function parseEntry({ content, contentType, omit = 'readOnly' }: { content: ContentMap; contentType: string | undefined; omit?: 'readOnly' | 'writeOnly' }) {
  const parsed: Array<SchemaObject | null> = []
  const entry = parseContentEntry({
    content,
    contentType,
    contentPointer: '#/paths/~1pets/post/requestBody/content',
    omit,
    refs,
    document,
    parse: (schema) => {
      parsed.push(schema)
      return ast.factory.createSchema({ type: 'unknown' })
    },
  })
  return { entry, parsed }
}

describe('pickStyleFields', () => {
  it('keeps a known style and drops an unknown one', () => {
    expect(pickStyleFields({ style: 'form', explode: false, allowReserved: true })).toStrictEqual({ style: 'form', explode: false, allowReserved: true })
    expect(pickStyleFields({ style: 'unknown' })).toStrictEqual({})
  })
})

describe('getEncodingFields', () => {
  it('drops an empty entry by property, and keeps an empty one by position', () => {
    expect(
      getEncodingFields({
        encoding: { file: { contentType: 'image/png' }, note: {} },
        prefixEncoding: [{}, { contentType: 'text/plain' }],
        itemEncoding: { style: 'form' },
      }),
    ).toStrictEqual({
      encoding: { file: { contentType: 'image/png' } },
      prefixEncoding: [{}, { contentType: 'text/plain' }],
      itemEncoding: { style: 'form' },
    })
  })
})

describe('getExamples', () => {
  it('prefers named examples and resolves a $ref to one', () => {
    expect(getExamples({ example: 'ignored', examples: { rex: { $ref: '#/components/examples/Rex' } } }, refs)).toStrictEqual({
      examples: [{ name: 'rex', summary: 'A dog', value: { name: 'Rex' } }],
    })
  })

  it('falls back to a single example', () => {
    expect(getExamples({ example: { name: 'Rex' } }, refs)).toStrictEqual({ examples: [{ value: { name: 'Rex' } }] })
    expect(getExamples({}, refs)).toStrictEqual({})
  })
})

describe('parseContentEntry', () => {
  it('lists the readOnly keys a request leaves out, through a $ref into components.mediaTypes', () => {
    const { entry } = parseEntry({ content: { 'application/json': { $ref: '#/components/mediaTypes/PetJson' } }, contentType: 'application/json' })

    expect(entry).toMatchObject({ keysToOmit: ['id'] })
  })

  it('lists the writeOnly keys a response leaves out', () => {
    const { entry } = parseEntry({
      content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } },
      contentType: 'application/json',
      omit: 'writeOnly',
    })

    expect(entry).toMatchObject({ keysToOmit: ['secret'] })
  })

  it('reads an emptied non-JSON body as binary', () => {
    const { parsed } = parseEntry({ content: { 'image/png': {} }, contentType: 'image/png' })

    expect(parsed).toStrictEqual([{ type: 'string', contentMediaType: 'application/octet-stream' }])
  })

  it('passes null for a content type the map does not have', () => {
    const { entry, parsed } = parseEntry({ content: { 'application/json': {} }, contentType: 'text/plain' })

    expect(parsed).toStrictEqual([null])
    expect(entry).toMatchObject({ keysToOmit: null })
  })

  it('drops the entry when parse returns null', () => {
    const entry = parseContentEntry({
      content: { 'application/json': {} },
      contentType: 'application/json',
      contentPointer: '#',
      omit: 'readOnly',
      refs,
      document,
      parse: () => null,
    })

    expect(entry).toBeNull()
  })

  it('types one item of a stream through itemSchema', () => {
    const { entry, parsed } = parseEntry({ content: { 'application/jsonl': { itemSchema: { type: 'string' } } }, contentType: 'application/jsonl' })

    expect(parsed).toStrictEqual([{ type: 'string' }])
    expect(entry?.stream).toMatchObject({ schema: { type: 'unknown' } })
  })
})
