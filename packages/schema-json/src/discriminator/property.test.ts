import { describe, expect, it } from 'vitest'
import { createRefs } from '../context/refs.ts'
import type { SchemaObject } from '../schema/schema-object.ts'
import { pinsProperty } from './property.ts'

function pinsKind(kind: SchemaObject): boolean {
  const refs = createRefs({ document: { components: { schemas: {} } }, schemaPrefix: '#/components/schemas/' })

  return pinsProperty({ schema: { type: 'object', properties: { kind } }, propertyName: 'kind', refs, seen: new Set() })
}

describe('pinsProperty', () => {
  it('accepts an enum and its nullable form', () => {
    expect(pinsKind({ enum: ['cat'] })).toBe(true)
    expect(pinsKind({ anyOf: [{ enum: ['cat'] }, { type: 'null' }] })).toBe(true)
  })

  it('refuses a union with a boolean member, which allows more than literals', () => {
    expect(pinsKind({ anyOf: [{ enum: ['cat'] }, true] })).toBe(false)
    expect(pinsKind({ oneOf: [{ const: 'cat' }, true] })).toBe(false)
  })

  it('accepts a nullable form whose null branch also holds a $ref', () => {
    expect(pinsKind({ anyOf: [{ enum: ['cat'] }, { $ref: '#/components/schemas/Null', type: 'null' }] })).toBe(true)
  })
})
