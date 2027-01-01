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
    type Link = (ref: string) => SchemaObject
    const byProperty =
      (name: string): Link =>
      ($ref) => ({ type: 'object', properties: { [name]: { $ref } } })

    // `Link0` refers to `Link1`, and so on. The last link refers to `Last`.
    const createChain = ({ length, link, defs }: { length: number; link: Link; defs: Record<string, SchemaObject> }) => {
      const links = Array.from({ length }, (_, index) => [`Link${index}`, link(`#/$defs/${index === length - 1 ? 'Last' : `Link${index + 1}`}`)] as const)
      const definitions = { ...Object.fromEntries(links), ...defs }
      const refs = createRefs({ document: { $defs: definitions } })
      const { parse } = createSchemaParser({ refs, definitions })
      return { root: parse({ schema: link('#/$defs/Link0'), name: 'Root' }), resolve: (name: string) => refs.resolveNode(`#/$defs/${name}`, parse) }
    }

    const targetOf = (node: ast.SchemaNode | undefined, index = 0) => (node?.type === 'object' ? ast.ref.getTarget(node.properties[index]?.schema) : undefined)

    const countTargets = (root: ast.SchemaNode) => {
      let targets = 0
      for (let target = targetOf(root); target; target = targetOf(target)) targets++
      return targets
    }

    it.each(['next', 'default', 'x-next'])('gives every ref its target when each schema refers to the next under "%s"', (name) => {
      expect(countTargets(createChain({ length: count, link: byProperty(name), defs: { Last: { type: 'string' } } }).root)).toBe(count + 1)
    })

    it('ends a cycle at the ref that closes it', () => {
      expect(countTargets(createChain({ length: count, link: byProperty('next'), defs: { Last: byProperty('next')('#/$defs/Link0') } }).root)).toBe(count + 1)
    })

    it('parses a chain of refs that have keywords next to them', () => {
      const link: Link = ($ref) => ({ type: 'object', properties: { next: { $ref, minProperties: 1 } } })

      expect(createChain({ length: count, link, defs: { Last: { type: 'object' } } }).root).toMatchObject({ type: 'object' })
    })

    it('reads a property named $ref as a property', () => {
      const { resolve } = createChain({ length: 100, link: byProperty('next'), defs: { Last: { type: 'object', properties: { $ref: { type: 'string' } } } } })

      expect(resolve('Last')).toMatchObject({ type: 'object', properties: [{ name: '$ref', schema: { type: 'string' } }] })
    })

    it('breaks a cycle at the same ref at every depth', () => {
      const ref = (name: string) => ({ $ref: `#/$defs/${name}` })
      const defs: Record<string, SchemaObject> = {
        Last: { type: 'object', properties: { default: ref('B'), next: ref('C') } },
        B: byProperty('next')('#/$defs/C'),
        C: byProperty('next')('#/$defs/B'),
      }

      for (const length of [1, 61, 62, 63, 64, 65, 200]) {
        const { resolve } = createChain({ length, link: byProperty('next'), defs })

        expect(targetOf(resolve('B')), `${length} links`).toMatchObject({ type: 'object' })
        expect(targetOf(targetOf(resolve('B'))), `${length} links`).toBeUndefined()
      }
    })

    it('leaves a definition that no keyword refers to out of the chain', () => {
      const defs: Record<string, SchemaObject> = {
        Last: { type: 'string', $defs: { Unused: { $ref: '#/$defs/B' } } },
        B: byProperty('next')('#/$defs/Last'),
      }

      expect(targetOf(createChain({ length: 100, link: byProperty('next'), defs }).resolve('B'))).toMatchObject({ type: 'string' })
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
