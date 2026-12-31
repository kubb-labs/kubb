import { describe, expect, it } from 'vitest'
import { createSchema } from '../nodes/schema.ts'
import { getEmbeddedJson } from './embedded-json.ts'

describe('schema.getEmbeddedJson', () => {
  const inner = createSchema({ type: 'object', properties: [] })

  it('returns the schema of a JSON string', () => {
    expect(getEmbeddedJson({ content: { mediaType: 'application/json', schema: inner } })).toBe(inner)
  })

  it('ignores other media types, encoded content, or no schema', () => {
    expect(getEmbeddedJson({ content: { mediaType: 'text/plain', schema: inner } })).toBeUndefined()
    expect(getEmbeddedJson({ content: { mediaType: 'application/json', encoding: 'base64', schema: inner } })).toBeUndefined()
    expect(getEmbeddedJson({ content: { mediaType: 'application/json' } })).toBeUndefined()
  })
})
