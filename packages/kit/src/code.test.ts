import { ast } from '@kubb/ast'
import { describe, expect, it } from 'vitest'
import { code } from './code.ts'
import type { RefName } from './from.ts'

function refName(name: string, path: string | null, space: 'type' | 'value' = 'value'): RefName {
  return { name, import: path ? ast.factory.createImport({ names: [{ name, space }], path }) : null, toString: () => name }
}

const pet = refName('Pet', '/gen/types/pet.ts', 'type')
const order = refName('Order', '/gen/types/order.ts', 'type')
const petSchema = refName('petSchema', '/gen/zod/pet.ts')

describe('code', () => {
  it('prints names, strings and numbers, and skips null, undefined and false', () => {
    const source = code`${pet}: ${'a'}${1}${null}${undefined}${false}`

    expect(source.text).toBe('Pet: a1')
  })

  it('keeps each import in the order of use, for createFile to merge', () => {
    const source = code`${petSchema} satisfies ${pet} | ${order} ${null}`

    expect(source.imports.map(({ names, path }) => ({ names: names.map(({ name }) => name), path }))).toStrictEqual([
      { names: ['petSchema'], path: '/gen/zod/pet.ts' },
      { names: ['Pet'], path: '/gen/types/pet.ts' },
      { names: ['Order'], path: '/gen/types/order.ts' },
    ])
  })

  it('keeps the imports of nested code', () => {
    const inner = code`z.ZodType<${pet}>`
    const source = code`satisfies ${inner}`

    expect(source.text).toBe('satisfies z.ZodType<Pet>')
    expect(source.imports.map((imp) => imp.names.map(({ name }) => name))).toStrictEqual([['Pet']])
  })

  it('joins parts with a separator and keeps their imports', () => {
    const source = code.join([pet, code`${order}[]`, 'string'], ' | ')

    expect(source.text).toBe('Pet | Order[] | string')
    expect(source.imports.map((imp) => imp.names.map(({ name }) => name))).toStrictEqual([['Pet'], ['Order']])
  })

  it('keeps default and namespace imports as they are', () => {
    const react = ast.factory.createImport({ names: [{ name: 'default', alias: 'React' }], path: 'react' })
    const zod = ast.factory.createImport({ names: [{ name: '*', alias: 'z' }], path: 'zod' })
    const source = code`${{ text: 'React', imports: [react, zod] }} ${pet}`

    expect(source.imports).toStrictEqual([react, zod, pet.import])
  })
})
