import { describe, expect, it } from 'vitest'
import { resolveSchemaIds, scanDocument } from './schemaIds.ts'

describe('scanDocument', () => {
  const none = { externalRef: false, schemaIds: false, pathRefs: false }

  it.each([
    { title: 'nothing for a document with no $ref or target', node: { openapi: '3.1.0', paths: {} }, expected: none },
    {
      title: 'nothing for an internal #/components ref, at any depth',
      node: { paths: { '/pets': { get: { responses: { '200': { schema: { $ref: '#/components/schemas/Pet' } } } } } } },
      expected: none,
    },
    {
      title: 'an external ref for a relative file ref',
      node: { components: { schemas: { Pet: { $ref: './schemas/Pet.yaml' } } } },
      expected: { ...none, externalRef: true },
    },
    {
      title: 'an external ref nested inside an array or an extension',
      node: { allOf: [{ $ref: '#/components/schemas/Base' }, { 'x-extra': { $ref: './extra.yaml' } }] },
      expected: { ...none, externalRef: true },
    },
    {
      title: 'a target for an $id',
      node: { components: { schemas: { Owner: { $id: 'https://example.com/owner' } } } },
      expected: { ...none, schemaIds: true },
    },
    { title: 'a target for an $anchor inside allOf', node: { allOf: [{ $anchor: 'pet' }] }, expected: { ...none, schemaIds: true } },
    {
      title: 'a target for a schema named like an extension',
      node: { components: { schemas: { 'x-pet': { $dynamicAnchor: 'pet' } } } },
      expected: { ...none, schemaIds: true },
    },
    {
      title: 'no target for an $anchor inside example data',
      node: { schemas: { Pet: { example: { $anchor: 'pet' }, enum: [{ $id: 'x' }] } } },
      expected: none,
    },
    { title: 'no target for an $id inside an extension', node: { 'x-meta': { $id: 'https://example.com/meta' } }, expected: none },
    {
      title: 'a path ref for a Swagger 2.0 ref into a response',
      node: { paths: { '/x': { get: { parameters: [{ $ref: '#/paths/~1x/get/responses/200/schema' }] } } } },
      expected: { ...none, pathRefs: true },
    },
  ])('finds $title', ({ node, expected }) => {
    expect(scanDocument(node)).toStrictEqual(expected)
  })
})

describe('resolveSchemaIds', () => {
  it('rewrites refs to an $id, an $anchor and a $dynamicAnchor into pointers', () => {
    const document = {
      components: {
        schemas: {
          Owner: { $id: 'https://example.com/owner' },
          Pet: { $anchor: 'pet' },
          Node: { $dynamicAnchor: 'node', properties: { child: { $dynamicRef: '#node' } } },
          Home: { properties: { owner: { $ref: 'https://example.com/owner' }, pet: { $ref: '#pet' } } },
        },
      },
    }

    resolveSchemaIds(document)

    expect(document.components.schemas.Home.properties).toStrictEqual({
      owner: { $ref: '#/components/schemas/Owner' },
      pet: { $ref: '#/components/schemas/Pet' },
    })
    expect(document.components.schemas.Node.properties.child).toStrictEqual({ $ref: '#/components/schemas/Node' })
  })

  it('picks the declaration in the nearest enclosing schema when an anchor is declared twice', () => {
    const document = {
      components: {
        schemas: {
          A: { $anchor: 'item', properties: { self: { $ref: '#item' } } },
          B: { $anchor: 'item', properties: { self: { $ref: '#item' } } },
        },
      },
    }

    resolveSchemaIds(document)

    expect(document.components.schemas.A.properties.self.$ref).toBe('#/components/schemas/A')
    expect(document.components.schemas.B.properties.self.$ref).toBe('#/components/schemas/B')
  })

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

  it.each(['headers', 'properties'])('leaves the instance data of a property named %s alone', (name) => {
    const document = {
      components: {
        schemas: {
          Pet: { $anchor: 'pet' },
          Doc: { properties: { [name]: { type: 'object', default: { $ref: '#pet' } } } },
        },
      },
    }

    resolveSchemaIds(document)

    expect(document.components.schemas.Doc.properties[name]!.default).toStrictEqual({ $ref: '#pet' })
    expect(scanDocument({ properties: { [name]: { example: { $anchor: 'x' } } } }).schemaIds).toBe(false)
  })
})
