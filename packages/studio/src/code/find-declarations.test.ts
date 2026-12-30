import { describe, expect, it } from 'vitest'
import { findDeclarations } from './find-declarations.ts'

describe('findDeclarations', () => {
  it('lists each top-level declared name with its offset, through export, and skips comments and strings', () => {
    const text = [
      '/** type Pet in a comment */',
      "const example = ' type Pet = {}'",
      'export type Pet = { id: number }',
      'export const petStatusEnum = {} as const',
      'export interface Tag {}',
      'export function getPet() {}',
    ].join('\n')

    const names = findDeclarations(text)

    expect(names.map((item) => item.name)).toEqual(['example', 'Pet', 'petStatusEnum', 'Tag', 'getPet'])
    for (const { name, offset } of names) expect(text.slice(offset, offset + name.length)).toBe(name)
  })
})
