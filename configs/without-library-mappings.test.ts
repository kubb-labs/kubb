import { decode, encode } from '@jridgewell/sourcemap-codec'
import { describe, expect, test } from 'vitest'
import { withoutLibraryMappings } from './without-library-mappings.ts'

describe('withoutLibraryMappings', () => {
  test('keeps the mappings of own code and renumbers its sources and names', () => {
    const map = {
      version: 3,
      sources: ['../../node_modules/zod/index.js', '../src/a.ts', '../../node_modules/.pnpm/yuku@1.0.0/node_modules/yuku/dist/index.js', '../src/b.ts'],
      names: ['parse', 'load', 'print', 'save'],
      mappings: encode([
        [
          [0, 0, 1, 0, 0],
          [10, 0, 2, 0],
          [20, 1, 5, 2, 1],
          [30, 2, 9, 0, 2],
        ],
        [[0, 3, 7, 4, 3]],
      ]),
    }

    const slim = withoutLibraryMappings(map)

    expect(slim.sources).toStrictEqual(['../src/a.ts', '../src/b.ts'])
    expect(slim.names).toStrictEqual(['load', 'save'])
    expect(decode(slim.mappings)).toStrictEqual([[[0], [20, 0, 5, 2, 0], [30]], [[0, 1, 7, 4, 1]]])
  })

  test('returns a map without library code as it is', () => {
    const map = { sources: ['../src/a.ts'], names: [], mappings: encode([[[0, 0, 0, 0]]]) }

    expect(withoutLibraryMappings(map)).toBe(map)
  })
})
