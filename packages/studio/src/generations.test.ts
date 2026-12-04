import { ast } from '@kubb/ast'
import { type Config, memoryStorage, type Plugin } from '@kubb/core'
import { addGenerator, defineExtension, type TemplateContext } from '@kubb/kit'
import { createMockedAdapter } from '@kubb/core/mocks'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { createGenerationStore, generate, hashOf, listDisk, type GenerationStore, type SourceFiles } from './generations.ts'

function sourceFiles(files: Record<string, string>): SourceFiles {
  const storage = memoryStorage()
  for (const [path, content] of Object.entries(files)) void storage.writeItem(`/project/${path}`, content)
  return { storage, root: '/project', paths: new Set(Object.keys(files)) }
}

async function addRun({ store, runId, files }: { store: GenerationStore; runId: string; files: Record<string, string> }) {
  const output = await store.keep({ runId, files: sourceFiles(files), maxSetMb: 1 })
  await store.add({ runId, output })
}

describe('createGenerationStore', () => {
  it('keeps the name of a ref schema but not the copy of its target', async () => {
    const pet = ast.factory.createSchema({ type: 'object', name: 'Pet', properties: [] })
    const ref = ast.factory.createSchema({ type: 'ref', name: 'Pet', ref: '#/components/schemas/Pet', schema: pet })
    const input = ast.factory.createInput({ schemas: [pet, ast.factory.createSchema({ type: 'array', name: 'Pets', items: [ref] })] })
    const store = createGenerationStore({ storage: memoryStorage(), maxCount: 4, maxMb: 10 })

    await store.keepInput({ runId: 'run-1', maxSetMb: 1, input })
    const kept = await store.readInput('run-1')

    expect(kept?.schemas[1]).toMatchObject({ type: 'array', items: [{ type: 'ref', name: 'Pet', ref: '#/components/schemas/Pet' }] })
    expect(JSON.stringify(kept)).not.toContain('"schema":')
  })

  it('counts a kept input toward the size limit and drops it with its run', async () => {
    const store = createGenerationStore({ storage: memoryStorage(), maxCount: 4, maxMb: 100 / (1024 * 1024) })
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

  it('removes the files of an entry an older agent indexed by jobId, and keeps the entries around a malformed one', async () => {
    const storage = memoryStorage()
    const older = createGenerationStore({ storage, maxCount: 4, maxMb: 10 })
    await addRun({ store: older, runId: 'old-1', files: { 'a.ts': 'one' } })
    await addRun({ store: older, runId: 'run-1', files: { 'b.ts': 'two' } })
    const index = JSON.parse((await storage.readItem('studio/generations.json'))!) as Array<{ runId: string }>
    const stored = index.map(({ runId, ...entry }) => (runId === 'old-1' ? { jobId: runId, ...entry } : { runId, ...entry }))
    await storage.writeItem('studio/generations.json', JSON.stringify([null, ...stored]))
    const old = (await older.get('old-1'))!

    const upgraded = createGenerationStore({ storage, maxCount: 4, maxMb: 10 })

    expect(await upgraded.get('old-1')).toBeUndefined()
    expect((await upgraded.get('run-1'))?.runId).toBe('run-1')
    await expect(upgraded.read({ generation: old, paths: ['a.ts'] })).resolves.toStrictEqual({ files: {} })
    await addRun({ store: upgraded, runId: 'run-2', files: { 'c.ts': 'three' } })
    expect(JSON.parse((await storage.readItem('studio/generations.json'))!)).toMatchObject([{ runId: 'run-1' }, { runId: 'run-2' }])
  })

  it('reads a generation back by its run id only, including after a restart', async () => {
    const storage = memoryStorage()
    await addRun({ store: createGenerationStore({ storage, maxCount: 4, maxMb: 10 }), runId: 'run-1', files: { 'a.ts': 'one' } })

    const restarted = createGenerationStore({ storage, maxCount: 4, maxMb: 10 })
    const generation = await restarted.get('run-1')

    expect(await restarted.get('run-2')).toBeUndefined()
    expect(generation?.output.hashes['a.ts']).toMatch(/^[0-9a-f]{16}$/)
    await expect(restarted.read({ generation: generation!, paths: ['a.ts', 'b.ts'] })).resolves.toStrictEqual({ files: { 'a.ts': 'one' } })
  })

  it('hashes the exact stored bytes, including leading and trailing whitespace', async () => {
    const store = createGenerationStore({ storage: memoryStorage(), maxCount: 4, maxMb: 10 })
    const output = await store.keep({ runId: 'run-1', files: sourceFiles({ 'a.ts': '\nexport const a = 1' }), maxSetMb: 1 })
    const disk = await store.keep({ runId: 'run-2', files: sourceFiles({ 'a.ts': 'export const a = 1\n' }), maxSetMb: 1 })

    expect(output.hashes['a.ts']).toBe(hashOf('\nexport const a = 1'))
    expect(output.hashes['a.ts']).not.toBe(disk.hashes['a.ts'])
  })

  it('pages through a file split on any line ending until nextCursor is null', async () => {
    const store = createGenerationStore({ storage: memoryStorage(), maxCount: 4, maxMb: 10 })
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
    const store = createGenerationStore({ storage: memoryStorage(), maxCount: 8, maxMb: 10 })
    const [first, second] = await Promise.all(['run-1', 'run-2'].map((runId) => store.keep({ runId, files: sourceFiles({ 'a.ts': runId }), maxSetMb: 1 })))

    await Promise.all([store.add({ runId: 'run-1', output: first! }), store.add({ runId: 'run-2', output: second! })])

    expect((await store.get('run-1'))?.runId).toBe('run-1')
    expect((await store.get('run-2'))?.runId).toBe('run-2')
  })

  it('keeps the index whole when an add lands while keepInitial hashes the files', async () => {
    const store = createGenerationStore({ storage: memoryStorage(), maxCount: 1, maxMb: 10 })
    const files = sourceFiles({ 'a.ts': 'same' })
    await store.keepInitial(files)
    const other = await store.keep({ runId: 'run-b', files: sourceFiles({ 'b.ts': 'other' }), maxSetMb: 1 })

    const [kept] = await Promise.all([store.keepInitial(files), store.add({ runId: 'run-b', output: other, initial: true })])

    // Whichever add came last, every indexed run still reads back its files.
    const indexed = [await store.get(kept.runId), await store.get('run-b')].filter((generation) => generation !== undefined)
    expect(indexed).not.toHaveLength(0)
    for (const generation of indexed) {
      const { files: read } = await store.read({ generation, paths: generation.output.paths })
      expect(Object.keys(read)).toStrictEqual(generation.output.paths)
    }
  })

  it('copies nothing on a reconnect whose files match an earlier capture', async () => {
    const base = memoryStorage()
    const written: Array<string> = []
    const storage = {
      ...base,
      async writeItem(key: string, value: string) {
        written.push(key)
        await base.writeItem(key, value)
      },
    }
    const store = createGenerationStore({ storage, maxCount: 4, maxMb: 10 })
    const files = sourceFiles({ 'a.ts': 'same', 'b.ts': 'also same' })
    const first = await store.keepInitial(files)
    written.length = 0

    const reused = await store.keepInitial(files)

    expect(reused.runId).toBe(first.runId)
    expect(written.filter((key) => key.includes('/output/'))).toStrictEqual([])
    await expect(store.read({ generation: reused, paths: ['a.ts'] })).resolves.toStrictEqual({ files: { 'a.ts': 'same' } })
  })

  it('copies the files of a capture that matches no earlier one', async () => {
    const store = createGenerationStore({ storage: memoryStorage(), maxCount: 4, maxMb: 10 })
    const first = await store.keepInitial(sourceFiles({ 'a.ts': 'one' }))

    const next = await store.keepInitial(sourceFiles({ 'a.ts': 'two' }))

    expect(next.runId).not.toBe(first.runId)
    await expect(store.read({ generation: next, paths: ['a.ts'] })).resolves.toStrictEqual({ files: { 'a.ts': 'two' } })
  })

  it.each([
    ['no output', { runId: 'run-x' }],
    ['output without paths', { runId: 'run-x', output: { hashes: {}, bytes: 0 } }],
    ['output with hashes as a list', { runId: 'run-x', output: { paths: [], hashes: [], bytes: 0 } }],
    ['output without bytes', { runId: 'run-x', output: { paths: [], hashes: {} } }],
  ])('skips an index entry with %s, so a later add still counts its budget', async (_label, entry) => {
    const storage = memoryStorage()
    await storage.writeItem('studio/generations.json', JSON.stringify([entry]))
    const store = createGenerationStore({ storage, maxCount: 4, maxMb: 10 })

    await addRun({ store, runId: 'run-1', files: { 'a.ts': 'one' } })

    expect(await store.get('run-x')).toBeUndefined()
    expect((await store.get('run-1'))?.runId).toBe('run-1')
  })

  it('keeps an entry an add committed while a slower index read was still waiting', async () => {
    const base = memoryStorage()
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
    const store = createGenerationStore({ storage, maxCount: 8, maxMb: 10 })
    const output = await store.keep({ runId: 'run-1', files: sourceFiles({ 'a.ts': 'one' }), maxSetMb: 1 })

    const reading = store.get('run-1')
    await store.add({ runId: 'run-1', output })
    slow.resolve()

    expect((await reading)?.runId).toBe('run-1')
    expect((await store.get('run-1'))?.runId).toBe('run-1')
  })

  it('drops the oldest past the count, and their files with them', async () => {
    const storage = memoryStorage()
    const store = createGenerationStore({ storage, maxCount: 2, maxMb: 10 })
    for (const runId of ['run-1', 'run-2', 'run-3']) await addRun({ store, runId, files: { 'a.ts': runId } })

    expect(await store.get('run-1')).toBeUndefined()
    expect((await store.get('run-3'))?.runId).toBe('run-3')
    expect((await storage.readKeys()).filter((key) => key.endsWith('a.ts'))).toHaveLength(2)
  })
})

describe('generate', () => {
  // Records where the build places each schema file.
  function makeConfig(name: string, placed: Array<string>): Config {
    const types = defineExtension({
      kind: 'plugin',
      meta: { name: 'types' },
      setup(options) {
        addGenerator({
          name: 'types',
          schema(node: ast.SchemaNode, gctx: TemplateContext) {
            placed.push(
              gctx.getResolver('types').file({ name: node.name!, extname: '.ts', root: gctx.root, output: { path: 'types', mode: 'directory' } }).path,
            )
            return null
          },
        })
        return options
      },
    })({ output: { path: 'types' } }) as unknown as Plugin
    const schemas = [ast.factory.createSchema({ type: 'string', name: 'Name' }), ast.factory.createSchema({ type: 'string', name })]

    return {
      root: '/project',
      input: './spec.json',
      output: { path: `./gen/${name}`, clean: true },
      shared: { path: './gen/common' },
      parsers: [],
      reporters: [],
      adapter: createMockedAdapter({ parse: async () => ast.factory.createInput({ schemas }) }),
      plugins: [types],
      storage: memoryStorage(),
    }
  }

  it('places a schema the other entries of the config file define too under shared.path, and keeps what they wrote there', async () => {
    const placed: Array<string> = []
    const animals = makeConfig('Animal', placed)
    const fruits = makeConfig('Fruit', [])
    await animals.storage.writeItem('/project/gen/common/types/fruit.ts', 'kept')

    await generate({ configs: [animals, fruits], allowExec: false })

    expect(placed).toStrictEqual(['/project/gen/common/types/name.ts', '/project/gen/Animal/types/animal.ts'])
    expect(await animals.storage.readItem('/project/gen/common/types/fruit.ts')).toBe('kept')
  })
})

describe('generate code index input positions', () => {
  it('places pointers in an input file inside the project, but not in one behind a symlink that leads outside it', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'kubb-index-input-'))
    const outside = await mkdtemp(path.join(tmpdir(), 'kubb-index-outside-'))
    try {
      await writeFile(path.join(root, 'spec.yaml'), 'openapi: 3.1.0\n')
      await writeFile(path.join(outside, 'spec.yaml'), 'secret: true\n')
      await symlink(outside, path.join(root, 'linked'), 'dir')
      const operations = [ast.factory.createOperation({ operationId: 'getPet', method: 'GET', path: '/pet', pointer: '#/paths/~1pet/get' })]
      const pet = defineExtension({ kind: 'plugin', meta: { name: 'pet' }, hooks: {} })()
      const config = (input: string): Config => ({
        root,
        input,
        output: { path: './gen' },
        parsers: [],
        reporters: [],
        adapter: Object.assign(createMockedAdapter({ parse: async () => ast.factory.createInput({ operations }) }), { locate: () => ({ start: 0, end: 1 }) }),
        plugins: [pet],
        storage: memoryStorage(),
      })

      const inside = await generate({ configs: [config('./spec.yaml')], allowExec: false, codeIndex: true })
      const linked = await generate({ configs: [config('./linked/spec.yaml')], allowExec: false, codeIndex: true })

      expect(inside.codeIndex?.inputPositions?.path).toBe('spec.yaml')
      expect(linked.codeIndex?.inputPositions).toBeUndefined()
    } finally {
      await rm(root, { recursive: true, force: true })
      await rm(outside, { recursive: true, force: true })
    }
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
})
