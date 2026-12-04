import { ast } from '@kubb/kit'
import { describe, expect, it } from 'vitest'
import { createRefs } from '../refs.ts'
import type { Document, SchemaObject } from '../types.ts'
import { type ContentMap, getEncodingFields, parseContentEntry } from './content.ts'

const document = {
  openapi: '3.2.0',
  info: { title: 'Content', version: '1' },
  paths: {},
  components: {
    schemas: {
      Pet: {
        type: 'object',
        properties: { id: { type: 'integer', readOnly: true }, name: { type: 'string' } },
      },
    },
    mediaTypes: { PetJson: { schema: { $ref: '#/components/schemas/Pet' } } },
  },
} as unknown as Document
const refs = createRefs(document)

function parseEntry({ content, contentType }: { content: ContentMap; contentType: string | undefined }) {
  const parsed: Array<SchemaObject | null> = []
  const entry = parseContentEntry({
    content,
    contentType,
    contentPointer: '#/paths/~1pets/post/requestBody/content',
    omit: 'readOnly',
    refs,
    document,
    parse: (schema) => {
      parsed.push(schema)
      return ast.factory.createSchema({ type: 'unknown' })
    },
  })
  return { entry, parsed }
}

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

describe('parseContentEntry', () => {
  it('lists the readOnly keys a request leaves out, through a $ref into components.mediaTypes', () => {
    const { entry } = parseEntry({ content: { 'application/json': { $ref: '#/components/mediaTypes/PetJson' } }, contentType: 'application/json' })

    expect(entry).toMatchObject({ keysToOmit: ['id'] })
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
})
