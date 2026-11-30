import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { diffFile, diffOutput, fingerprintFile, readOutputFiles, readOutputFingerprints } from './fileChanges.ts'
import { memoryStorage } from './storages/memoryStorage.ts'

describe('diffOutput', () => {
  it('compares each generated file with disk, and lists the files `clean` would delete', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'kubb-dry-run-'))
    try {
      await mkdir(join(dir, 'gen'))
      await writeFile(join(dir, 'gen/pet.ts'), 'a\nb\nc')
      await writeFile(join(dir, 'gen/tag.ts'), 'same')
      await writeFile(join(dir, 'gen/legacy.ts'), 'old')
      const storage = memoryStorage()
      await storage.writeItem(join(dir, 'gen/pet.ts'), 'a\nB\nc\nd')
      await storage.writeItem(join(dir, 'gen/tag.ts'), 'same')
      await storage.writeItem(join(dir, 'gen/toy.ts'), 'new')
      const paths = new Set(['pet.ts', 'tag.ts', 'toy.ts'].map((name) => join(dir, 'gen', name)))

      const previousFiles = await readOutputFiles(join(dir, 'gen'))
      expect(await diffOutput({ storage, paths, clean: true, previousFiles })).toStrictEqual({
        files: [
          { status: 'M', path: join(dir, 'gen/pet.ts'), added: 2, removed: 1 },
          { status: 'A', path: join(dir, 'gen/toy.ts'), added: 1, removed: 0 },
          { status: 'D', path: join(dir, 'gen/legacy.ts'), added: 0, removed: 1 },
        ],
        unchanged: 1,
        fromLockfile: 0,
      })
      expect((await diffOutput({ storage, paths, clean: false, previousFiles })).files.map((file) => file.status)).toStrictEqual(['M', 'A'])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe('diffFile', () => {
  it.each([
    ['a modified file', 'a\nb\nc', 'a\nB\nc\nd'],
    ['a file with surrounding blank lines', '\n\n  a\nb\n\n', 'a\nb\nc'],
    ['an unchanged file', 'a\nb\n', '\na\nb'],
    ['an edit that keeps the length', 'a\nb\nc', 'a\nc\nb'],
    ['non-ASCII lines', 'é\n🐶\nb', 'é\n🐱\nb'],
  ])('gives the same change against a fingerprint as against the text, for %s', (_label, stored, next) => {
    const path = '/gen/pet.ts'

    expect(diffFile({ path, next, previous: fingerprintFile(stored) })).toStrictEqual(diffFile({ path, next, previous: stored }))
  })
})

describe('readOutputFingerprints', () => {
  it('fingerprints every file below the folder and counts the lines a deletion removes, blank lines above the first included', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'kubb-fingerprints-'))
    try {
      await mkdir(join(dir, 'gen/nested'), { recursive: true })
      await writeFile(join(dir, 'gen/pet.ts'), 'a\nb\nc\n')
      await writeFile(join(dir, 'gen/nested/tag.ts'), '\n\nd')
      await writeFile(join(dir, 'gen/blank.ts'), '  \n')
      const fingerprints = await readOutputFingerprints(join(dir, 'gen'))

      expect(new Map([...fingerprints].map(([path, fingerprint]) => [path, fingerprint.deletedLines]))).toStrictEqual(
        new Map([
          [join(dir, 'gen/pet.ts'), 3],
          [join(dir, 'gen/nested/tag.ts'), 3],
          [join(dir, 'gen/blank.ts'), 0],
        ]),
      )
      expect(await readOutputFingerprints(join(dir, 'missing'))).toStrictEqual(new Map())
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
