import { ast } from '@kubb/ast'
import { describe, expect, it } from 'vitest'
import { createRefs } from '../schema/refs.ts'
import { createSchemaParser } from './schema-parser.ts'
import type { SchemaObject } from '../schema/schema-object.ts'

const $defs: Record<string, SchemaObject> = {
  Cat: { type: 'object', properties: { kind: { type: 'string' } } },
  Dog: { type: 'object', properties: { kind: { type: 'string' } } },
}

function parseWithDefs(schema: SchemaObject) {
  const refs = createRefs({ document: { ...schema, $defs } })
  return createSchemaParser({ refs, definitions: $defs }).parse({ schema, name: 'Pet' })
}

describe('createSchemaParser with JSON Schema', () => {
  it('keeps a $ref to a schema in $defs as a reference', () => {
    const node = parseWithDefs({ type: 'object', properties: { cat: { $ref: '#/$defs/Cat' } }, required: ['cat'] })

    const cat = node.type === 'object' ? node.properties[0] : undefined

    expect(node).toMatchObject({ type: 'object', name: 'Pet' })
    expect(cat).toMatchObject({ name: 'cat', required: true, schema: { type: 'ref', name: 'Cat', ref: '#/$defs/Cat' } })
    expect(ast.ref.getTarget(cat!.schema)).toMatchObject({ type: 'object' })
  })

  it('reads a $ref to a missing schema as unknown', () => {
    expect(parseWithDefs({ $ref: '#/$defs/Missing' })).toMatchObject({ type: 'unknown' })
  })

  it('matches a bare schema name in a discriminator mapping with its $defs reference', () => {
    const node = parseWithDefs({
      oneOf: [{ $ref: '#/$defs/Cat' }, { $ref: '#/$defs/Dog' }],
      discriminator: { propertyName: 'kind', mapping: { cat: 'Cat', dog: 'Dog' } },
    })

    expect(node).toMatchObject({
      type: 'union',
      members: ['cat', 'dog'].map((value) => ({
        type: 'intersection',
        members: [{ type: 'ref' }, { properties: [{ name: 'kind', schema: { enumValues: [value] } }] }],
      })),
    })
  })
})
