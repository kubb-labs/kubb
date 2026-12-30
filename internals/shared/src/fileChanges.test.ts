import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createFileChangeTracker, diffFile, diffOutput, fingerprintFile, readFingerprints, readOutputFiles } from './fileChanges.ts'
import { type Config, Hookable, type KubbHooks } from '@kubb/core'

describe('diffOutput', () => {
  it('compares each generated file with disk, and lists the files `clean` would delete', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'kubb-dry-run-'))
    try {
      await mkdir(join(dir, 'gen'))
      await writeFile(join(dir, 'gen/pet.ts'), 'a\nb\nc')
      await writeFile(join(dir, 'gen/tag.ts'), 'same')
      await writeFile(join(dir, 'gen/legacy.ts'), 'old')
      const generated = new Map([
        [join(dir, 'gen/pet.ts'), 'a\nB\nc\nd'],
        [join(dir, 'gen/tag.ts'), 'same'],
        [join(dir, 'gen/toy.ts'), 'new'],
      ])
      const readAfter = async (filePath: string) => generated.get(filePath) ?? null
      const paths = new Set(generated.keys())

      const previousFiles = await readOutputFiles(join(dir, 'gen'))
      expect(await diffOutput({ readAfter, paths, clean: true, previousFiles })).toStrictEqual({
        files: [
          { path: join(dir, 'gen/pet.ts'), status: 'modified', additions: 2, deletions: 1 },
          { path: join(dir, 'gen/toy.ts'), status: 'added', additions: 1, deletions: 0 },
          { path: join(dir, 'gen/legacy.ts'), status: 'deleted', additions: 0, deletions: 1 },
        ],
        unchanged: 1,
        fromLockfile: 0,
      })
      expect((await diffOutput({ readAfter, paths, clean: false, previousFiles })).files.map((file) => file.status)).toStrictEqual(['modified', 'added'])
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

describe('readFingerprints', () => {
  it('fingerprints each file that exists and counts the lines a deletion removes, blank lines above the first included', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'kubb-fingerprints-'))
    try {
      await mkdir(join(dir, 'gen/nested'), { recursive: true })
      await writeFile(join(dir, 'gen/pet.ts'), 'a\nb\nc\n')
      await writeFile(join(dir, 'gen/nested/tag.ts'), '\n\nd')
      await writeFile(join(dir, 'gen/blank.ts'), '  \n')
      const paths = ['pet.ts', 'nested/tag.ts', 'blank.ts', 'missing.ts'].map((name) => join(dir, 'gen', name))
      const fingerprints = readFingerprints(paths)

      expect(new Map([...fingerprints].map(([path, fingerprint]) => [path, fingerprint.deletedLines]))).toStrictEqual(
        new Map([
          [join(dir, 'gen/pet.ts'), 3],
          [join(dir, 'gen/nested/tag.ts'), 3],
          [join(dir, 'gen/blank.ts'), 0],
        ]),
      )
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
    const config = { root, output: { path: 'gen', clean: true } } as Config
    const hooks = new Hookable<KubbHooks>()
    const tracker = createFileChangeTracker({ hooks, enabled: true })
    const pet = join(root, 'gen', 'pet.ts')

    await hooks.callHook('kubb:plugins:start', { config } as never)
    await hooks.callHook('kubb:plugins:done', { config, files: [{ path: pet }] } as never)
    await hooks.callHook('kubb:file:processed', { file: { path: pet }, source: 'export type Pet = {\n  id: number\n}' } as never)
    const generation = tracker.take(config)

    expect(generation?.paths).toStrictEqual(new Set([pet]))
    expect(await generation?.count()).toMatchObject({ added: 1, deleted: 1, additions: 3, deletions: 1 })
    expect(tracker.take(config)).toBeUndefined()
    await rm(root, { recursive: true, force: true })
  })

  it.each([
    ['with an output pass', { format: 'oxfmt' }],
    ['with `output.clean`', { clean: true }],
    ['with neither', {}],
  ])('counts the change of a file outside the output folder %s', async (_label, output) => {
    const root = await mkdtemp(join(tmpdir(), 'kubb-tracker-'))
    const config = { root, output: { path: 'gen', ...output } } as Config
    const hooks = new Hookable<KubbHooks>()
    const tracker = createFileChangeTracker({ hooks, enabled: true })
    const client = join(root, 'client.ts')
    await writeFile(client, 'export const client = 1\n')

    await hooks.callHook('kubb:plugins:start', { config } as never)
    await hooks.callHook('kubb:plugins:done', { config, files: [{ path: client }] } as never)
    await writeFile(client, 'export const client = 2\n')
    await hooks.callHook('kubb:file:processed', { file: { path: client }, source: 'export const client = 2\n' } as never)

    expect(await tracker.take(config)?.count()).toMatchObject({ added: 0, modified: 1, additions: 1, deletions: 1 })
    await rm(root, { recursive: true, force: true })
  })

  it.each([
    ['as soon as it starts', ['kubb:plugins:start', 'kubb:plugins:done']],
    ['without an input, so before it writes', ['kubb:plugins:done']],
  ] as const)('counts a config before the next one writes the same file, %s', async (_label, names) => {
    const root = await mkdtemp(join(tmpdir(), 'kubb-tracker-'))
    const configs = ['first', 'second'].map((name) => ({ name, root, output: { path: 'gen', format: 'oxfmt' } }) as Config)
    const hooks = new Hookable<KubbHooks>()
    const tracker = createFileChangeTracker({ hooks, enabled: true })
    const pet = join(root, 'gen', 'pet.ts')
    await mkdir(join(root, 'gen'))

    for (const [index, config] of configs.entries()) {
      for (const name of names) await hooks.callHook(name, { config, files: [{ path: pet }] } as never)
      await writeFile(pet, 'line\n'.repeat(index + 1))
    }

    // The terminal asks for the totals late, once the second config wrote its file too.
    const totals = await Promise.all(configs.map((config) => tracker.take(config)?.count()))
    expect(totals).toMatchObject([
      { added: 1, additions: 1 },
      { modified: 1, additions: 1 },
    ])
    await rm(root, { recursive: true, force: true })
  })

  it('hands over the printed text of a run that writes nothing', async () => {
    const config = { root: '/project', output: { path: 'gen', write: false } } as Config
    const hooks = new Hookable<KubbHooks>()
    const tracker = createFileChangeTracker({ hooks, enabled: true })

    await hooks.callHook('kubb:plugins:done', { config, files: [{ path: '/project/gen/pet.ts' }] } as never)
    await hooks.callHook('kubb:file:processed', { file: { path: '/project/gen/pet.ts' }, source: 'export {}' } as never)

    expect(tracker.take(config)?.texts).toStrictEqual(new Map([['/project/gen/pet.ts', 'export {}']]))
  })
})
