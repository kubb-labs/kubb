import { describe, expect, it } from 'vitest'
import { createRefs } from '../../refs.ts'
import type { Document, SchemaObject } from '../../types.ts'
import { collectSiblingProperties } from './siblingProperties.ts'

describe('collectSiblingProperties', () => {
  it('keeps an own `__proto__` property from an allOf member and from the outer properties', () => {
    const refs = createRefs({ openapi: '3.1.0', info: { title: 'Test', version: '1.0.0' }, paths: {} } as Document)
    const member = JSON.parse('{ "properties": { "__proto__": { "type": "string" }, "name": { "type": "string" } } }') as SchemaObject
    const outer = JSON.parse('{ "__proto__": { "type": "integer" } }') as Record<string, unknown>

    const fromMember = collectSiblingProperties([member], refs)
    const fromOuter = collectSiblingProperties([], refs, outer)

    expect(Object.keys(fromMember)).toStrictEqual(['__proto__', 'name'])
    expect(Object.getOwnPropertyDescriptor(fromMember, '__proto__')?.value).toStrictEqual({ type: 'string' })
    expect(Object.getOwnPropertyDescriptor(fromOuter, '__proto__')?.value).toStrictEqual({ type: 'integer' })
  })
})
