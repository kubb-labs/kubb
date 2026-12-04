import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { createFileChangeTracker, diffFile, diffOutput, fingerprintFile, readOutputFiles, readOutputFingerprints } from './fileChanges.ts'
import { type Config, Hookable, type KubbHooks, memoryStorage } from '@kubb/core'

// Recorded but real, so a test can see which files the tracker reads.
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return { ...actual, readFile: vi.fn(actual.readFile) }
})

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

describe('FileChangeTracker', () => {
  it('counts each file as the run writes it, and a file only the old output had as deleted', async () => {
    const root = await mkdtemp(join(tmpdir(), 'kubb-tracker-'))
    await mkdir(join(root, 'gen'))
    await writeFile(join(root, 'gen', 'old.ts'), 'export {}\n')
    const storage = { name: 'fs', readItem: async () => null } as unknown as Config['storage']
    const config = { root, output: { path: 'gen', clean: true }, storage } as Config
    const hooks = new Hookable<KubbHooks>()
    const tracker = createFileChangeTracker({ hooks, enabled: true })
    const pet = join(root, 'gen', 'pet.ts')

    await hooks.callHook('kubb:generation:start', { config } as never)
    await hooks.callHook('kubb:plugins:end', { config } as never)
    await hooks.callHook('kubb:file:processed', { file: { path: pet }, source: 'export type Pet = {\n  id: number\n}', stored: null } as never)
    await hooks.callHook('kubb:files:processing:end', { files: [{ path: pet }], unchanged: [] } as never)
    const generation = tracker.take()

    expect(generation?.paths).toStrictEqual(new Set([pet]))
    expect(await generation?.count({ config, storage })).toMatchObject({ added: 1, deleted: 1, linesAdded: 3, linesRemoved: 1 })
    expect(tracker.take()).toBeUndefined()
    await rm(root, { recursive: true, force: true })
  })

  it('reads the old text of a file outside the output folder, and not of a new file inside it', async () => {
    const root = await mkdtemp(join(tmpdir(), 'kubb-tracker-'))
    await mkdir(join(root, 'gen'))
    const outside = join(root, 'index.ts')
    await writeFile(outside, 'export * from "./gen"\n')
    const inside = join(root, 'gen', 'pet.ts')
    const config = { root, output: { path: 'gen', clean: false }, storage: memoryStorage() } as Config
    const hooks = new Hookable<KubbHooks>()
    createFileChangeTracker({ hooks, enabled: true, dryRun: true })

    await hooks.callHook('kubb:generation:start', { config } as never)
    await hooks.callHook('kubb:plugins:end', { config } as never)
    vi.mocked(readFile).mockClear()
    await hooks.callHook('kubb:files:processing:start', { files: [{ path: outside }, { path: inside }] } as never)

    const read = vi.mocked(readFile).mock.calls.map(([file]) => file)
    expect(read).toContain(outside)
    expect(read).not.toContain(inside)
    await rm(root, { recursive: true, force: true })
  })
})
