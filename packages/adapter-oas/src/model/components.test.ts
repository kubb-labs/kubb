import { createRefs } from '@kubb/schema-json'
import { describe, expect, it } from 'vitest'
import type { Document } from '../types.ts'
import { getSchemas } from './components.ts'

function readSchemas(document: Document, options: Parameters<typeof getSchemas>[1] = {}) {
  const { components, renames } = getSchemas(document, options, createRefs({ document }))
  return { components, renames, schemas: Object.fromEntries(components.map(({ name, schema }) => [name, schema])) }
}

describe('getSchemas', () => {
  const base: Document = {
    openapi: '3.0.3',
    info: { title: '', version: '' },
    paths: {},
  } as Document

  it.each([
    {
      title: 'component schemas',
      components: { schemas: { Pet: { type: 'object', properties: { name: { type: 'string' } } } } },
      pointer: '#/components/schemas/Pet',
      expected: { Pet: { type: 'object', properties: { name: { type: 'string' } } } },
    },
    {
      title: 'response schemas',
      components: {
        responses: {
          PetResponse: { description: 'A pet', content: { 'application/json': { schema: { type: 'object', properties: { id: { type: 'integer' } } } } } },
        },
      },
      pointer: '#/components/responses/PetResponse',
      expected: { PetResponse: { type: 'object', properties: { id: { type: 'integer' } } } },
    },
    {
      title: 'requestBody schemas',
      components: {
        requestBodies: { CreatePet: { content: { 'application/json': { schema: { type: 'object', properties: { name: { type: 'string' } } } } } } },
      },
      pointer: '#/components/requestBodies/CreatePet',
      expected: { CreatePet: { type: 'object', properties: { name: { type: 'string' } } } },
    },
  ])('returns $title without renaming', ({ components, pointer, expected }) => {
    const document = { ...base, components } as Document

    const { schemas, renames } = readSchemas(document)
    expect(schemas).toMatchObject(expected)
    expect(renames.has(pointer)).toBe(false)
  })

  it('resolves same-source collisions with numeric suffixes', () => {
    const document: Document = {
      ...base,
      components: {
        schemas: {
          pet: { type: 'object', properties: { id: { type: 'integer' } } },
          Pet: { type: 'object', properties: { name: { type: 'string' } } },
        },
      },
    }

    const { schemas, renames } = readSchemas(document)

    // first entry keeps original name, second gets numeric suffix
    expect(Object.keys(schemas).sort()).toStrictEqual(['Pet2', 'pet'])
    expect(renames.has('#/components/schemas/pet')).toBe(false)
    expect(renames.get('#/components/schemas/Pet')).toBe('Pet2')
  })

  it('resolves three-way collision across all sources with semantic suffixes', () => {
    const document: Document = {
      ...base,
      components: {
        schemas: {
          Pet: { type: 'object' },
        },
        responses: {
          Pet: {
            description: 'Pet response',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { id: { type: 'integer' } },
                },
              },
            },
          },
        },
        requestBodies: {
          Pet: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { name: { type: 'string' } },
                },
              },
            },
          },
        },
      },
    }

    const { schemas, renames } = readSchemas(document)

    expect(Object.keys(schemas).sort()).toStrictEqual(['PetRequest', 'PetResponse', 'PetSchema'])
    expect(renames.get('#/components/schemas/Pet')).toBe('PetSchema')
    expect(renames.get('#/components/responses/Pet')).toBe('PetResponse')
    expect(renames.get('#/components/requestBodies/Pet')).toBe('PetRequest')
  })

  it('skips a semantic suffix that another component already uses', () => {
    const document: Document = {
      ...base,
      components: {
        schemas: {
          Pet: { type: 'object', properties: { name: { type: 'string' } } },
          PetSchema: { type: 'object', properties: { id: { type: 'integer' } } },
        },
        responses: {
          Pet: { description: 'ok', content: { 'application/json': { schema: { type: 'object', properties: { ok: { type: 'boolean' } } } } } },
        },
      },
    }

    const { components, schemas, renames } = readSchemas(document)

    expect(Object.keys(schemas).sort()).toStrictEqual(['PetResponse', 'PetSchema', 'PetSchema2'])
    expect(schemas.PetSchema).toStrictEqual({ type: 'object', properties: { id: { type: 'integer' } } })
    expect(schemas.PetSchema2).toStrictEqual({ type: 'object', properties: { name: { type: 'string' } } })
    expect(renames.get('#/components/schemas/Pet')).toBe('PetSchema2')
    expect(renames.has('#/components/schemas/PetSchema')).toBe(false)
    expect(components.find(({ name }) => name === 'PetSchema')?.pointer).toBe('#/components/schemas/PetSchema')
    expect(components.find(({ name }) => name === 'PetSchema2')?.pointer).toBe('#/components/schemas/Pet')
  })

  it('skips a numeric suffix that another component already uses', () => {
    const document: Document = {
      ...base,
      components: {
        schemas: {
          Pet: { type: 'object', properties: { a: { type: 'string' } } },
          pet: { type: 'object', properties: { b: { type: 'string' } } },
          Pet2: { type: 'object', properties: { c: { type: 'string' } } },
        },
      },
    }

    const { schemas, renames } = readSchemas(document)

    expect(Object.keys(schemas).sort()).toStrictEqual(['Pet', 'Pet2', 'pet3'])
    expect(schemas.Pet2).toStrictEqual({ type: 'object', properties: { c: { type: 'string' } } })
    expect(renames.get('#/components/schemas/pet')).toBe('pet3')
  })

  it('detects collisions from different casing that normalizes to the same PascalCase', () => {
    const document: Document = {
      ...base,
      components: {
        schemas: {
          pet_list: { type: 'object', properties: { a: { type: 'string' } } },
        },
        responses: {
          PetList: {
            description: 'ok',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { b: { type: 'string' } },
                },
              },
            },
          },
        },
      },
    }

    const { renames } = readSchemas(document)

    // both normalize to PetList → semantic suffixes applied
    expect(renames.get('#/components/schemas/pet_list')).toBe('pet_listSchema')
    expect(renames.get('#/components/responses/PetList')).toBe('PetListResponse')
  })

  it('sorts schemas by $ref dependency (referenced schema appears first)', () => {
    const document: Document = {
      ...base,
      components: {
        schemas: {
          Order: {
            type: 'object',
            properties: { pet: { $ref: '#/components/schemas/Pet' } },
          },
          Pet: { type: 'object', properties: { name: { type: 'string' } } },
        },
      },
    }

    const { components } = readSchemas(document)

    expect(components.map(({ name }) => name)).toStrictEqual(['Pet', 'Order'])
  })

  it('places a component with a numeric name after the schema it refers to', () => {
    const document: Document = {
      ...base,
      components: {
        schemas: { Pet: { type: 'object' } },
        responses: {
          '404': {
            description: 'Not found',
            content: { 'application/json': { schema: { type: 'object', properties: { pet: { $ref: '#/components/schemas/Pet' } } } } },
          },
        },
      },
    }

    const { components } = readSchemas(document)

    expect(components.map(({ name }) => name)).toStrictEqual(['Pet', '404'])
  })

  it('handles $ref cycles without throwing', () => {
    const document: Document = {
      ...base,
      components: {
        schemas: {
          A: { properties: { b: { $ref: '#/components/schemas/B' } } },
          B: { properties: { a: { $ref: '#/components/schemas/A' } } },
        },
      },
    }

    expect(Object.keys(readSchemas(document).schemas).sort()).toStrictEqual(['A', 'B'])
  })

  it('does not collect $defs under dependentSchemas as components', () => {
    const document: Document = {
      ...base,
      openapi: '3.1.0',
      components: {
        schemas: {
          Pet: { type: 'object', dependentSchemas: { name: { $defs: { Tag: { type: 'string' } } } } },
        },
      },
    } as unknown as Document

    const { schemas, renames } = readSchemas(document)

    expect(Object.keys(schemas)).toStrictEqual(['Pet'])
    expect(renames.size).toBe(0)
  })

  it('collects nested $defs and maps their references to unique emitted schema names', () => {
    const document: Document = {
      ...base,
      openapi: '3.1.0',
      components: {
        schemas: {
          Box: {
            type: 'object',
            properties: { card: { $ref: '#/components/schemas/Box/$defs/Card' } },
            $defs: {
              Card: {
                type: 'object',
                properties: {
                  rank: { type: 'string' },
                  next: { $ref: '#/components/schemas/Box/$defs/Card' },
                },
              },
            },
          },
          Shelf: {
            type: 'object',
            properties: { card: { $ref: '#/components/schemas/Shelf/$defs/Card' } },
            $defs: {
              Card: { type: 'object', properties: { label: { type: 'string' } } },
            },
          },
          Actual: {
            type: 'object',
            $defs: { Internal: { type: 'string' } },
          },
          Alias: { $ref: '#/components/schemas/Actual' },
        },
      },
    } as unknown as Document

    const { schemas, renames } = readSchemas(document)

    expect(schemas).toMatchObject({
      Box_Card: { type: 'object', properties: { rank: { type: 'string' }, next: { $ref: '#/components/schemas/Box/$defs/Card' } } },
      Shelf_Card: { type: 'object', properties: { label: { type: 'string' } } },
    })
    expect(renames.get('#/components/schemas/Box/$defs/Card')).toBe('Box_Card')
    expect(renames.get('#/components/schemas/Shelf/$defs/Card')).toBe('Shelf_Card')
    expect(schemas.Actual_Internal).toBeDefined()
    expect(schemas.Alias_Internal).toBeUndefined()
  })

  it('respects contentType when extracting response schemas', () => {
    const document: Document = {
      ...base,
      components: {
        responses: {
          PetResponse: {
            description: 'ok',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { id: { type: 'integer' } },
                },
              },
              'application/xml': {
                schema: {
                  type: 'object',
                  properties: { xml: { type: 'string' } },
                },
              },
            },
          },
        },
      },
    }

    const { schemas } = readSchemas(document, { contentType: 'application/xml' })

    expect(schemas).toMatchObject({
      PetResponse: {
        type: 'object',
        properties: { xml: { type: 'string' } },
      },
    })
  })
})
