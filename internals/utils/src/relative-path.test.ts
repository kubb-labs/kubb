import { relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { relativePath } from './relative-path.ts'

const resolved = ['/repo', '/repo/gen', '/repo/gen/pet.ts', '/repo/gen/models/pet.ts', '/repo/gen-extra/pet.ts', '/repo/..cache/pet.ts', '/other/pet.ts']
const unresolved = ['/', '/repo/', '/repo//gen', '/repo/./gen', '/repo/gen/..', '/repo/gen/../lib/pet.ts', './gen/pet.ts', 'gen', '']
const paths = [...resolved, ...unresolved]

describe('relativePath', () => {
  it.each(paths)('returns what path.relative returns from %j', (from) => {
    expect(paths.map((to) => relativePath(from, to))).toStrictEqual(paths.map((to) => relative(from, to)))
  })
})
