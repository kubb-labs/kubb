import { describe, expect, it } from 'vitest'
import type { TagObject } from '../types.ts'
import { toInputTags } from './tag.ts'

describe('toInputTags', () => {
  it('keeps the string fields of a 3.2 tag and drops the rest', () => {
    const tags = [
      {
        name: 'pets',
        summary: 'Pets',
        description: 'Pet operations',
        parent: 'store',
        kind: 'nav',
        externalDocs: { url: 'https://example.com', description: 'Docs' },
      },
      { name: 'store', summary: 1, description: null, parent: ['x'], kind: {}, externalDocs: { description: 'No url' } },
    ] as unknown as Array<TagObject>

    expect(toInputTags(tags)).toStrictEqual([
      {
        name: 'pets',
        summary: 'Pets',
        description: 'Pet operations',
        parent: 'store',
        kind: 'nav',
        externalDocs: { url: 'https://example.com', description: 'Docs' },
      },
      { name: 'store' },
    ])
  })

  it('skips a tag without a string name', () => {
    const tags = [{ description: 'No name' }, { name: 42 }, { name: 'pets' }] as unknown as Array<TagObject>

    expect(toInputTags(tags)).toStrictEqual([{ name: 'pets' }])
  })
})
