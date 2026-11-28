import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import type { OperationNode, SchemaNode } from '@kubb/ast'
import { Hookable, type KubbHooks, memoryStorage } from '@kubb/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  compareOutputs,
  createBuildTracker,
  diffBuilds,
  diffFile,
  diffOutput,
  fingerprintFile,
  readOutputFiles,
  readOutputFingerprints,
  startWatcher,
} from './utils.ts'

describe('startWatcher', () => {
  let dir: string
  const stops: Array<() => Promise<void>> = []

  afterEach(async () => {
    for (const stop of stops.splice(0)) await stop()
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  it('debounces a burst of saves into one build and names the change', async () => {
    dir = await mkdtemp(join(tmpdir(), 'kubb-watch-'))
    const file = join(dir, 'petstore.yaml')
    await writeFile(file, 'openapi: 3.1.0\n')
    const builds: Array<Array<string>> = []
    const messages: Array<string> = []

    stops.push(
      await startWatcher(
        [file],
        async (paths) => {
          builds.push(paths)
        },
        { info: (message) => messages.push(message), error: (message) => messages.push(message) },
      ),
    )
    // The watch starts asynchronously; give it a moment before the first write.
    await new Promise((resolve) => setTimeout(resolve, 50))

    await writeFile(file, 'openapi: 3.1.0\ninfo: {}\n')
    // An atomic save: write a temporary file and move it over the watched one.
    await writeFile(join(dir, 'petstore.yaml.tmp'), 'openapi: 3.1.0\ninfo: { title: pets }\n')
    await rename(join(dir, 'petstore.yaml.tmp'), file)

    await vi.waitFor(() => expect(builds).toHaveLength(1), { timeout: 2_000 })
    await new Promise((resolve) => setTimeout(resolve, 200))

    expect(builds).toStrictEqual([[file]])
    expect(messages.length).toBeGreaterThan(0)
    expect(messages.every((message) => stripVTControlCharacters(message).endsWith(`${relative(process.cwd(), file)} changed`))).toBe(true)
  })
})

describe('createBuildTracker and diffBuilds', () => {
  const ctx = {} as KubbHooks['kubb:generate:schema'][1]

  async function build(hooks: Hookable<KubbHooks>, { schemas, operations }: { schemas: Array<string>; operations: Array<string> }) {
    for (const name of schemas) await hooks.callHook('kubb:generate:schema', { name } as SchemaNode, ctx)
    for (const operationId of operations) await hooks.callHook('kubb:generate:operation', { operationId } as OperationNode, ctx)
  }

  it('reports the schema and operation names added and removed since the last build', async () => {
    const hooks = new Hookable<KubbHooks>()
    const tracker = createBuildTracker(hooks)

    await build(hooks, { schemas: ['Pet', 'Order'], operations: ['getPet'] })
    const previous = tracker.take()
    await build(hooks, { schemas: ['Pet', 'Pet', 'Tag'], operations: ['getPet', 'addPet', 'deletePet'] })

    expect(diffBuilds(previous, tracker.take())).toStrictEqual({
      schemas: { added: 1, removed: 1 },
      operations: { added: 2, removed: 0 },
    })
  })
})

describe('compareOutputs', () => {
  it('counts unchanged and lockfile matches, skips paths without output, and passes both texts of a change', async () => {
    const after = new Map([
      ['same.ts', 'same'],
      ['formatted.ts', 'raw'],
      ['changed.ts', 'b'],
    ])
    const before = new Map([
      ['same.ts', 'same'],
      ['formatted.ts', 'pretty'],
      ['changed.ts', 'a'],
    ])
    const changes: Array<unknown> = []

    const counts = await compareOutputs({
      paths: new Set(['same.ts', 'formatted.ts', 'changed.ts', 'missing.ts']),
      readAfter: async (path) => after.get(path) ?? null,
      readBefore: async (path) => before.get(path) ?? null,
      lockfile: { matches: ({ key }) => key === 'formatted.ts' },
      onChange: ({ change, before, after, index }) => void changes.push({ path: change.path, before, after, index }),
    })

    expect(counts).toStrictEqual({ unchanged: 2, fromLockfile: 1 })
    expect(changes).toStrictEqual([{ path: 'changed.ts', before: 'a', after: 'b', index: 2 }])
  })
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
