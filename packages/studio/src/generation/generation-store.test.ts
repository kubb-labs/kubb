import { ast } from '@kubb/ast'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { SourceFiles } from './generate.ts'
import { GenerationStore, listDisk } from './generation-store.ts'
import { memoryCache } from '../testing.ts'

function sourceFiles(files: Record<string, string>): SourceFiles {
  return { read: async (file) => files[file], paths: new Set(Object.keys(files)) }
}

async function addRun({ store, runId, files }: { store: GenerationStore; runId: string; files: Record<string, string> }) {
  const output = await store.keep({ runId, files: sourceFiles(files), maxSetMb: 1 })
  await store.add({ runId, output })
}

describe('GenerationStore', () => {
  it('keeps the name of a ref schema but not the copy of its target', async () => {
    const pet = ast.factory.createSchema({ type: 'object', name: 'Pet', properties: [] })
    const ref = ast.factory.createSchema({ type: 'ref', name: 'Pet', ref: '#/components/schemas/Pet', schema: pet })
    const input = ast.factory.createInput({ schemas: [pet, ast.factory.createSchema({ type: 'array', name: 'Pets', items: [ref] })] })
    const store = new GenerationStore({ storage: memoryCache(), maxCount: 4, maxMb: 10 })

    await store.keepInput({ runId: 'run-1', maxSetMb: 1, input })
    const kept = await store.readInput('run-1')

    expect(kept?.schemas[1]).toMatchObject({ type: 'array', items: [{ type: 'ref', name: 'Pet', ref: '#/components/schemas/Pet' }] })
    expect(JSON.stringify(kept)).not.toContain('"schema":')
  })

  it('keeps a document, and none when it is missing, circular, or over the size limit', async () => {
    const store = new GenerationStore({ storage: memoryCache(), maxCount: 4, maxMb: 10 })
    const document = { openapi: '3.1.0', info: { title: 'Pet store' } }
    const circular: Record<string, unknown> = {}
    circular.self = circular

    await expect(store.keepDocument({ runId: 'run-1', maxSetMb: 1, document })).resolves.toBe(Buffer.byteLength(JSON.stringify(document)))
    await expect(store.readDocument('run-1')).resolves.toStrictEqual(document)
    await expect(store.keepDocument({ runId: 'run-2', maxSetMb: 1, document: null })).resolves.toBe(0)
    await expect(store.keepDocument({ runId: 'run-2', maxSetMb: 1, document: circular })).resolves.toBe(0)
    await expect(store.keepDocument({ runId: 'run-2', maxSetMb: 10 / (1024 * 1024), document })).resolves.toBe(0)
    await expect(store.readDocument('run-2')).resolves.toBeUndefined()
  })

  it('counts a kept input toward the size limit and drops it with its run', async () => {
    const store = new GenerationStore({ storage: memoryCache(), maxCount: 4, maxMb: 100 / (1024 * 1024) })
    const inputBytes = await store.keepInput({
      maxSetMb: 1,
      runId: 'run-1',
      input: ast.factory.createInput({ meta: { description: 'x'.repeat(200) } }),
    })
    const output = await store.keep({ runId: 'run-1', files: sourceFiles({ 'a.ts': 'one' }), maxSetMb: 1 })
    await store.add({ runId: 'run-1', output, inputBytes })
    await addRun({ store, runId: 'run-2', files: { 'b.ts': 'two' } })

    expect(await store.get('run-1')).toBeUndefined()
    await expect(store.readInput('run-1')).resolves.toBeUndefined()
  })

  it('drops an entry whose output set the index does not hold, and removes its files', async () => {
    const storage = memoryCache()
    const older = new GenerationStore({ storage, maxCount: 4, maxMb: 10 })
    await addRun({ store: older, runId: 'cut-1', files: { 'a.ts': 'one' } })
    await addRun({ store: older, runId: 'run-1', files: { 'b.ts': 'two' } })
    const stored: Array<Record<string, unknown>> = JSON.parse((await storage.readItem('studio/generations.json'))!)
    await storage.writeItem('studio/generations.json', JSON.stringify(stored.map((entry) => (entry.runId === 'cut-1' ? { ...entry, output: null } : entry))))

    const store = new GenerationStore({ storage, maxCount: 4, maxMb: 10 })

    expect(await store.get('cut-1')).toBeUndefined()
    expect((await store.get('run-1'))?.runId).toBe('run-1')
    await addRun({ store, runId: 'run-2', files: { 'c.ts': 'three' } })
    expect(storage.keys().some((key) => key.endsWith('a.ts'))).toBe(false)
  })

  it('removes the files of an entry an older runner indexed by jobId, and keeps the entries around a malformed one', async () => {
    const storage = memoryCache()
    const older = new GenerationStore({ storage, maxCount: 4, maxMb: 10 })
    await addRun({ store: older, runId: 'old-1', files: { 'a.ts': 'one' } })
    await addRun({ store: older, runId: 'run-1', files: { 'b.ts': 'two' } })
    const index = (await storage.readItem('studio/generations.json'))!
    const stored: Array<unknown> = JSON.parse(index.replace('"runId":"old-1"', '"jobId":"old-1"'))
    await storage.writeItem('studio/generations.json', JSON.stringify([null, ...stored]))
    const old = (await older.get('old-1'))!

    const upgraded = new GenerationStore({ storage, maxCount: 4, maxMb: 10 })

    expect(await upgraded.get('old-1')).toBeUndefined()
    expect((await upgraded.get('run-1'))?.runId).toBe('run-1')
    await expect(upgraded.read({ generation: old, paths: ['a.ts'] })).resolves.toStrictEqual({ files: {} })
    await addRun({ store: upgraded, runId: 'run-2', files: { 'c.ts': 'three' } })
    expect(JSON.parse((await storage.readItem('studio/generations.json'))!)).toMatchObject([{ runId: 'run-1' }, { runId: 'run-2' }])
  })

  it('pages through a file split on any line ending until nextCursor is null', async () => {
    const store = new GenerationStore({ storage: memoryCache(), maxCount: 4, maxMb: 10 })
    await addRun({ store, runId: 'run-1', files: { 'a.ts': 'l0\r\nl1\rl2\nl3\nl4' } })
    const generation = (await store.get('run-1'))!

    await expect(store.read({ generation, paths: ['a.ts'], limit: 2 })).resolves.toStrictEqual({
      files: { 'a.ts': 'l0\nl1' },
      pages: { 'a.ts': { nextCursor: 2, totalLines: 5 } },
    })
    await expect(store.read({ generation, paths: ['a.ts'], cursor: 4, limit: 10 })).resolves.toStrictEqual({
      files: { 'a.ts': 'l4' },
      pages: { 'a.ts': { nextCursor: null, totalLines: 5 } },
    })
    await expect(store.read({ generation, paths: ['a.ts'], cursor: 9, limit: 2 })).resolves.toStrictEqual({
      files: { 'a.ts': '' },
      pages: { 'a.ts': { nextCursor: null, totalLines: 5 } },
    })
  })

  it('keeps both of two generations added at the same time', async () => {
    const store = new GenerationStore({ storage: memoryCache(), maxCount: 8, maxMb: 10 })
    const [first, second] = await Promise.all(['run-1', 'run-2'].map((runId) => store.keep({ runId, files: sourceFiles({ 'a.ts': runId }), maxSetMb: 1 })))

    await Promise.all([store.add({ runId: 'run-1', output: first! }), store.add({ runId: 'run-2', output: second! })])

    expect((await store.get('run-1'))?.runId).toBe('run-1')
    expect((await store.get('run-2'))?.runId).toBe('run-2')
  })

  it('keeps the index whole when an add lands while keepInitial reuses an entry', async () => {
    const base = memoryCache()
    let onEmpty: (() => void) | undefined
    const storage = {
      ...base,
      async empty(prefix: string) {
        const callback = onEmpty
        onEmpty = undefined
        callback?.()
        await base.empty(prefix)
      },
    }
    const store = new GenerationStore({ storage, maxCount: 1, maxMb: 10 })
    const files = sourceFiles({ 'a.ts': 'same' })
    const first = await store.keepInitial(files)
    const other = await store.keep({ runId: 'run-b', files: sourceFiles({ 'b.ts': 'other' }), maxSetMb: 1 })
    let added: Promise<void> | undefined
    // The reuse drops its candidate copy. An initial add that evicts the match starts right then.
    onEmpty = () => {
      added = store.add({ runId: 'run-b', output: other, initial: true })
    }

    const reused = await store.keepInitial(files)
    await added

    expect(reused.runId).toBe(first.runId)
    // The later add wins, and the index still points at files that exist.
    expect((await store.get('run-b'))?.runId).toBe('run-b')
    expect(storage.keys().some((key) => key.endsWith('b.ts'))).toBe(true)
  })

  it('keeps an entry an add committed while a slower index read was still waiting', async () => {
    const base = memoryCache()
    const slow = Promise.withResolvers<void>()
    let first = true
    const storage = {
      ...base,
      async readItem(key: string) {
        // The first index read returns what was on disk before the add, but only after the add committed.
        const value = await base.readItem(key)
        if (key.endsWith('generations.json') && first) {
          first = false
          await slow.promise
        }
        return value
      },
    }
    const store = new GenerationStore({ storage, maxCount: 8, maxMb: 10 })
    const output = await store.keep({ runId: 'run-1', files: sourceFiles({ 'a.ts': 'one' }), maxSetMb: 1 })

    const reading = store.get('run-1')
    await store.add({ runId: 'run-1', output })
    slow.resolve()

    expect((await reading)?.runId).toBe('run-1')
    expect((await store.get('run-1'))?.runId).toBe('run-1')
  })

  it('drops the oldest past the count, and their files with them', async () => {
    const storage = memoryCache()
    const store = new GenerationStore({ storage, maxCount: 2, maxMb: 10 })
    for (const runId of ['run-1', 'run-2', 'run-3']) await addRun({ store, runId, files: { 'a.ts': runId } })

    expect(await store.get('run-1')).toBeUndefined()
    expect((await store.get('run-3'))?.runId).toBe('run-3')
    expect(storage.keys().filter((key) => key.endsWith('a.ts'))).toHaveLength(2)
  })
})

describe('listDisk', () => {
  it('lists an output folder named with two leading dots, and nothing outside the root', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'kubb-list-disk-'))
    try {
      await mkdir(path.join(root, '..cache'))
      await writeFile(path.join(root, '..cache', 'pet.ts'), 'export {}')

      expect((await listDisk({ root, outputPath: '..cache', maxFiles: 10 }))?.paths).toStrictEqual(new Set(['..cache/pet.ts']))
      expect(await listDisk({ root, outputPath: '..', maxFiles: 10 })).toBeUndefined()
      expect(await listDisk({ root, outputPath: '.', maxFiles: 10 })).toBeUndefined()
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('takes in the runtime files a run writes to a hidden folder, so they do not count as changed', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'kubb-list-disk-'))
    try {
      await mkdir(path.join(root, 'gen', '.kubb'), { recursive: true })
      await writeFile(path.join(root, 'gen', '.kubb', 'fetch.ts'), 'export {}')
      await writeFile(path.join(root, 'gen', 'pet.ts'), 'export {}')

      expect((await listDisk({ root, outputPath: 'gen', maxFiles: 10 }))?.paths).toStrictEqual(new Set(['gen/.kubb/fetch.ts', 'gen/pet.ts']))
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
