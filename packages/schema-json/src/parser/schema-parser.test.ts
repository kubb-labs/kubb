import { ast } from '@kubb/ast'
import { describe, expect, it } from 'vitest'
import { createRefs } from '../context/refs.ts'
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

  describe('a long chain of refs', () => {
    const count = 5000
    const link = (index: number): SchemaObject => ({ type: 'object', properties: { next: { $ref: `#/$defs/Link${index}` } } })
    const parseChain = (last: SchemaObject) => {
      const chain: Record<string, SchemaObject> = { [`Link${count - 1}`]: last }
      for (let index = 0; index < count - 1; index++) chain[`Link${index}`] = link(index + 1)
      const node = createSchemaParser({ refs: createRefs({ document: { $defs: chain } }), definitions: chain }).parse({ schema: link(0), name: 'Root' })

      // Follows `next` from target to target, and counts the refs that have one.
      let targets = 0
      for (let target: ast.SchemaNode | undefined = node; target?.type === 'object'; targets++) target = ast.ref.getTarget(target.properties[0]?.schema)
      return targets - 1
    }

    it('gives every ref its target when each schema refers to the next', () => {
      expect(parseChain({ type: 'string' })).toBe(count - 1)
    })

    it('ends a cycle at the ref that closes it', () => {
      expect(parseChain(link(0))).toBe(count)
    })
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

  it('keeps the bigint default when integerType is passed as undefined', () => {
    const refs = createRefs({ document: {} })
    const parse = createSchemaParser({ refs, options: { integerType: undefined } }).parse

    expect(parse({ schema: { type: 'integer', format: 'int64' } })).toMatchObject({ type: 'bigint' })
  })
})

describe('default: null', () => {
  const document = {
    $defs: { Name: { type: 'string', default: 'Fido' } satisfies SchemaObject },
    properties: { name: { type: 'string', default: 'Fido' } },
  }
  const parse = (schema: SchemaObject) => createSchemaParser({ refs: createRefs({ document }), definitions: document.$defs }).parse({ schema })

  it('keeps it as the default of a schema that is not nullable', () => {
    expect(parse({ type: 'string', default: null }).default).toBeNull()
    expect(parse({ enum: ['a', 'b'], default: null }).default).toBeNull()
  })

  it('leaves it out on a nullable schema', () => {
    expect(parse({ type: ['string', 'null'], default: null }).default).toBeUndefined()
    expect(parse({ enum: ['a', null], default: null }).default).toBeUndefined()
  })

  it('wins over the default of an allOf fragment', () => {
    expect(parse({ default: null, allOf: [{ type: 'string', default: 'Fido' }] }).default).toBeNull()
  })

  it('wins over the default of a single allOf member', () => {
    expect(parse({ default: null, allOf: [{ $ref: '#/$defs/Name' }] }).default).toBeNull()
  })

  it('wins over the default of an inlined $ref target', () => {
    expect(parse({ $ref: '#/properties/name', default: null })).toMatchObject({ type: 'string', default: null })
    expect(parse({ $ref: '#/properties/name' })).toMatchObject({ type: 'string', default: 'Fido' })
  })
})
