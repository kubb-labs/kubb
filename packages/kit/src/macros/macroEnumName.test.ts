import { ast } from '@kubb/ast'
import type { SchemaNode } from '@kubb/ast'
import { describe, expect, it } from 'vitest'
import { macroEnumName } from './macroEnumName.ts'

function apply(node: SchemaNode, parentName: string | null | undefined = 'Pet'): SchemaNode {
  return ast.macro.apply(node, [macroEnumName({ parentName, propName: 'status', enumSuffix: 'enum' })], { depth: 'shallow' })
}

describe('macroEnumName', () => {
  it('names a string enum from its parent and property', () => {
    const node = ast.factory.createSchema({ type: 'enum', primitive: 'string', enumValues: ['available', 'sold'] })

    expect(apply(node).name).toBe('PetStatusEnum')
  })

  it('names an enum without a parent from its property alone', () => {
    const node = ast.factory.createSchema({ type: 'enum', primitive: 'string', enumValues: ['available'] })

    expect(apply(node, null).name).toBe('StatusEnum')
  })

  it('leaves a boolean enum anonymous, dropping a name it had', () => {
    const node = ast.factory.createSchema({ type: 'enum', primitive: 'boolean', enumValues: [true], name: 'Flag' })

    expect(apply(node).name).toBeNull()
  })

  it('returns a node that is not an enum unchanged', () => {
    const node = ast.factory.createSchema({ type: 'string', name: 'Status' })

    expect(apply(node)).toBe(node)
  })
})
