import { stripVTControlCharacters, styleText } from 'node:util'
import { describe, expect, it } from 'vitest'
import { formatTable } from './table.ts'

describe('formatTable', () => {
  it('pads each column to its widest cell', () => {
    expect(
      formatTable([
        ['id', 'version'],
        ['plugin-zod', '5.0.0'],
      ]),
    ).toEqual(['id          version', 'plugin-zod  5.0.0'])
  })

  it('aligns a colored cell by the text it shows', () => {
    const lines = formatTable([
      ['id', 'version'],
      [styleText('yellow', 'plugin-ts', { validateStream: false }), '5.0.0'],
    ])

    expect(lines.map(stripVTControlCharacters)).toEqual(['id         version', 'plugin-ts  5.0.0'])
  })
})
