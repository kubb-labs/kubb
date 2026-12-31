import { stripVTControlCharacters, styleText } from 'node:util'
import { describe, expect, it } from 'vitest'
import { formatTable } from './table.ts'

describe('formatTable', () => {
  it('aligns a colored cell by the text it shows', () => {
    const lines = formatTable([
      ['id', 'version'],
      [styleText('yellow', 'plugin-ts', { validateStream: false }), '5.0.0'],
    ])

    expect(lines.map(stripVTControlCharacters)).toEqual(['id         version', 'plugin-ts  5.0.0'])
  })
})
