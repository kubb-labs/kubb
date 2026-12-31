import { describe, expect, it } from 'vitest'
import { createResponse } from './response.ts'
import { createSchema } from './schema.ts'

describe('createResponse', () => {
  const schema = createSchema({ type: 'string' })

  it('leaves keysToOmit out when there is nothing to omit', () => {
    const [content] = createResponse({ statusCode: '200', schema }).content ?? []

    expect(content).toStrictEqual({ kind: 'Content', contentType: 'application/json', schema })
  })

  it('keeps the keys to omit', () => {
    const [content] = createResponse({ statusCode: '200', schema, keysToOmit: ['id'] }).content ?? []

    expect(content?.keysToOmit).toStrictEqual(['id'])
  })
})
