import { ast, createSchemas, type Diagnostic, Diagnostics } from '@kubb/kit'
import { describe, expect, it } from 'vitest'
import { formatMap, specialCasedFormats } from '../../constants.ts'
import { createRefs } from '../../refs.ts'
import { createSchemaParser } from '../../schemaParser.ts'
import type { SchemaObject } from '../../types.ts'

const documentWith = (schemas: Record<string, SchemaObject>) => ({ components: { schemas } })
const setup = (document: object) => createSchemas({ document, rules: [createSchemaParser({ refs: createRefs(document) }).rule] })

describe('createSchemaParser', () => {
  it.each<{ title: string; toSchema: (ref: string) => SchemaObject }>([
    { title: 'a $ref', toSchema: (ref) => ({ $ref: ref, minItems: 1 }) },
    { title: 'a one-member allOf', toSchema: (ref) => ({ allOf: [{ $ref: ref }], minItems: 1 }) },
  ])('parses the target of $title that several positions share once', ({ toSchema }) => {
    const refTo = (level: number) => toSchema(`#/components/schemas/Level${level}`)
    const levels = [1, 2, 3].map((level) => [`Level${level}`, { type: 'array', prefixItems: Array.from({ length: 10 }, () => refTo(level - 1)) }])
    const document = documentWith({ Level0: { type: 'array', items: { type: 'string' } }, ...Object.fromEntries(levels) })
    const node = setup(document).parse({ schema: refTo(3) })
    const [first, ...rest] = ast.schema.narrow(node, 'tuple')!.items!
    const [inner, ...innerRest] = ast.schema.narrow(first, 'tuple')!.items!

    expect(rest.every((item) => item === first)).toBe(true)
    expect(innerRest.every((item) => item === inner)).toBe(true)
  })
})

describe('report', () => {
  it('does not warn on any format the parser handles', () => {
    const properties = Object.fromEntries([...Object.keys(formatMap), ...specialCasedFormats].map((format) => [format, { type: 'string' as const, format }]))
    const schemas = setup({})
    schemas.parse({ schema: { type: 'object', properties }, pointer: '#/components/schemas/Pet' })

    const reported: Array<Diagnostic> = []
    Diagnostics.scope(
      (diagnostic) => reported.push(diagnostic),
      () => schemas.finish(),
    )

    expect(reported).toStrictEqual([])
  })
})

describe('collectProperties', () => {
  it('keeps an own `__proto__` property from an allOf member and from the outer properties', () => {
    const refs = createRefs(documentWith({}))
    const member = JSON.parse('{ "properties": { "__proto__": { "type": "string" }, "name": { "type": "string" } } }') as SchemaObject
    const outer = JSON.parse('{ "__proto__": { "type": "integer" } }') as Record<string, unknown>

    const fromMember = refs.collectProperties([member])
    const fromOuter = refs.collectProperties([], outer)

    expect(Object.keys(fromMember)).toStrictEqual(['__proto__', 'name'])
    expect(Object.getOwnPropertyDescriptor(fromMember, '__proto__')?.value).toStrictEqual({ type: 'string' })
    expect(Object.getOwnPropertyDescriptor(fromOuter, '__proto__')?.value).toStrictEqual({ type: 'integer' })
  })
})
