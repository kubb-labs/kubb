import { ast } from '@kubb/kit'
import { describe, expect, it } from 'vitest'
import { createRefs } from '../context/refs.ts'
import { createSchemaParser } from '../parser/schema-parser.ts'
import type { SchemaObject } from '../schema/schema-object.ts'

function parserFor(schemas: Record<string, SchemaObject>) {
  const refs = createRefs({ document: { components: { schemas } }, schemaPrefix: '#/components/schemas/' })
  return createSchemaParser({ refs, definitions: schemas })
}

describe('createSchemaParser', () => {
  it.each<{ title: string; toSchema: (ref: string) => SchemaObject }>([
    { title: 'a $ref', toSchema: (ref) => ({ $ref: ref, minItems: 1 }) },
    { title: 'a one-member allOf', toSchema: (ref) => ({ allOf: [{ $ref: ref }], minItems: 1 }) },
  ])('parses the target of $title that several positions share once', ({ toSchema }) => {
    const refTo = (level: number) => toSchema(`#/components/schemas/Level${level}`)
    const levels = [1, 2, 3].map((level) => [`Level${level}`, { type: 'array', prefixItems: Array.from({ length: 10 }, () => refTo(level - 1)) }])
    const parser = parserFor({ Level0: { type: 'array', items: { type: 'string' } }, ...Object.fromEntries(levels) })
    const node = parser.parse({ schema: refTo(3) })
    const [first, ...rest] = ast.schema.narrow(node, 'tuple')!.items!
    const [inner, ...innerRest] = ast.schema.narrow(first, 'tuple')!.items!

    expect(rest.every((item) => item === first)).toBe(true)
    expect(innerRest.every((item) => item === inner)).toBe(true)
  })
})
