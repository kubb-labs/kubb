import { describe, expect, it } from 'vitest'
import { createProperty } from '../nodes/property.ts'
import { createSchema } from '../nodes/schema.ts'
import { apply, type Macro } from './macro.ts'

describe('apply', () => {
  it('orders pre before unmarked before post regardless of list order', () => {
    const order: Array<string> = []
    const track = (name: 'pre' | 'plain' | 'post', enforce?: 'pre' | 'post'): Macro => ({
      name,
      enforce,
      schema: () => {
        order.push(name)
        return undefined
      },
    })

    apply(createSchema({ type: 'string' }), [track('post', 'post'), track('plain'), track('pre', 'pre')])

    expect(order).toEqual(['pre', 'plain', 'post'])
  })

  it('skips a macro when its `match` predicate returns false', () => {
    const root = createSchema({ type: 'integer' })
    const macro: Macro = {
      name: 'only-string',
      match: (node) => 'type' in node && node.type === 'string',
      schema: (node) => ({ ...node, description: 'touched' }),
    }

    expect(apply(root, [macro])).toBe(root)
  })

  it('passes the visitor context as this and as the second argument', () => {
    const child = createSchema({ type: 'string' })
    const root = createSchema({ type: 'object', properties: [createProperty({ name: 'id', schema: child })] })
    const seen: Array<boolean> = []

    apply(root, [
      {
        name: 'context',
        schema(_node, context) {
          seen.push(this === context)
          return undefined
        },
      },
    ])

    expect(seen).toStrictEqual([true, true])
  })

  it('rewrites matching schema nodes deep in the tree', () => {
    const root = createSchema({ type: 'object', properties: [createProperty({ name: 'count', schema: createSchema({ type: 'integer' }) })] })
    const macro: Macro = { name: 'integer-to-string', schema: (node) => (node.type === 'integer' ? { ...node, type: 'string' } : undefined) }

    const next = apply(root, [macro])
    const prop = 'properties' in next ? next.properties[0] : undefined

    expect(prop?.schema.type).toBe('string')
  })
})
