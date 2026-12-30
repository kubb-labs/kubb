import { describe, expect, it } from 'vitest'
import { resolveSchemaIds, scanDocument } from './schema-ids.ts'

describe('scanDocument', () => {
  const none = { hasExternalRef: false, hasSchemaIds: false }

  it.each([
    {
      title: 'nothing for an internal #/components ref, at any depth',
      node: { paths: { '/pets': { get: { responses: { '200': { schema: { $ref: '#/components/schemas/Pet' } } } } } } },
      expected: none,
    },
    {
      title: 'an external ref nested inside an array or an extension',
      node: { allOf: [{ $ref: '#/components/schemas/Base' }, { 'x-extra': { $ref: './extra.yaml' } }] },
      expected: { ...none, hasExternalRef: true },
    },
    { title: 'a target for an $anchor inside allOf', node: { allOf: [{ $anchor: 'pet' }] }, expected: { ...none, hasSchemaIds: true } },
    {
      title: 'a target for a schema named like an extension',
      node: { components: { schemas: { 'x-pet': { $dynamicAnchor: 'pet' } } } },
      expected: { ...none, hasSchemaIds: true },
    },
    {
      title: 'no target for an $anchor inside example data',
      node: { schemas: { Pet: { example: { $anchor: 'pet' }, enum: [{ $id: 'x' }] } } },
      expected: none,
    },
  ])('finds $title', ({ node, expected }) => {
    expect(scanDocument(node)).toStrictEqual(expected)
  })
})

describe('resolveSchemaIds', () => {
  it('reads an $anchor in a header, parameter or response named like an extension', () => {
    const document = {
      components: {
        headers: { 'x-rate-limit': { schema: { $anchor: 'limit', type: 'integer' } } },
        schemas: { Usage: { properties: { limit: { $ref: '#limit' } } } },
      },
    }

    resolveSchemaIds(document)

    expect(document.components.schemas.Usage.properties.limit.$ref).toBe('#/components/headers/x-rate-limit/schema')
  })

  it('leaves the instance data of a property named properties alone', () => {
    const document = {
      components: {
        schemas: {
          Pet: { $anchor: 'pet' },
          Doc: { properties: { properties: { type: 'object', default: { $ref: '#pet' } } } },
        },
      },
    }

    resolveSchemaIds(document)

    expect(document.components.schemas.Doc.properties.properties.default).toStrictEqual({ $ref: '#pet' })
    expect(scanDocument({ properties: { properties: { example: { $anchor: 'x' } } } }).hasSchemaIds).toBe(false)
  })
})
