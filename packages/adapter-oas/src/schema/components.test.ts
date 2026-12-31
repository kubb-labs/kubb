import { createRefs } from '@kubb/schema-json'
import { describe, expect, it } from 'vitest'
import type { Document } from '../document/document.ts'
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
  }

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

    expect(Object.keys(schemas).toSorted()).toStrictEqual(['PetResponse', 'PetSchema', 'PetSchema2'])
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

    expect(Object.keys(schemas).toSorted()).toStrictEqual(['Pet', 'Pet2', 'pet3'])
    expect(schemas.Pet2).toStrictEqual({ type: 'object', properties: { c: { type: 'string' } } })
    expect(renames.get('#/components/schemas/pet')).toBe('pet3')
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

  it('names a response whose schema is true, and omits one whose schema is false', () => {
    const document = {
      ...base,
      components: {
        responses: {
          Anything: { description: 'ok', content: { 'application/json': { schema: true } } },
          Nothing: { description: 'ok', content: { 'application/json': { schema: false } } },
        },
      },
    } as unknown as Document

    const { schemas } = readSchemas(document)

    expect(schemas).toStrictEqual({ Anything: {} })
  })
})
