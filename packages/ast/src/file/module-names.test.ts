import { describe, expect, it } from 'vitest'
import { createConst, createType } from '../nodes/code.ts'
import { createSource } from '../nodes/file.ts'
import { getSpace } from './module-names.ts'

describe('getSpace', () => {
  it.each([
    ['space', createSource({ name: 'Pet', space: 'type', nodes: [createConst({ name: 'Pet' })] }), 'type'],
    ['a Type node', createSource({ name: 'Pet', nodes: [createType({ name: 'Pet' })] }), 'type'],
    ['a Const node', createSource({ name: 'pet', nodes: [createConst({ name: 'pet' })] }), 'value'],
  ])('reads the space from %s', (_label, source, space) => {
    expect(getSpace(source)).toBe(space)
  })
})
