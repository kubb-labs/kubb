import { memoryStorage } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { createGenerationStore, type GenerationStore, type SourceFiles } from './generations.ts'
import { diffFiles, diffWithKept, MAX_DIFF_FILES, MAX_DIFF_LINES } from './runPatch.ts'

async function sourceFiles(files: Record<string, string>): Promise<SourceFiles> {
  const storage = memoryStorage()
  for (const [path, content] of Object.entries(files)) await storage.writeItem(`/project/${path}`, content)
  return { storage, root: '/project', paths: new Set(Object.keys(files)) }
}

async function addRun({ store, runId, files }: { store: GenerationStore; runId: string; files: Record<string, string> }) {
  const output = await store.keep({ runId, files: await sourceFiles(files), maxSetMb: 1 })
  await store.add({ runId, output })
}

/** Keeps `files` as the next run, without adding it, and diffs it against the store. */
async function diffNext({ store, files, runId = 'next' }: { store: GenerationStore; files: Record<string, string>; runId?: string }) {
  const source = await sourceFiles(files)
  const { hashes } = await store.keep({ runId, files: source, maxSetMb: 1 })
  return diffWithKept({ runId, generations: store, files: source, hashes })
}

const lines = (count: number, prefix: string) => Array.from({ length: count }, (_, index) => `${prefix} ${index}`).join('\n') + '\n'

describe('diffWithKept', () => {
  it('diffs a modified file against the latest kept set', async () => {
    const store = createGenerationStore({ storage: memoryStorage(), maxCount: 4, maxMb: 10 })
    await addRun({ store, runId: 'run-1', files: { 'pet.ts': 'export const pet = 0\n' } })
    await addRun({ store, runId: 'run-2', files: { 'pet.ts': 'export const pet = 1\n' } })

    const diff = await diffNext({ store, files: { 'pet.ts': 'export const pet = 2\n' } })

    expect(diff).toStrictEqual({
      base: { run: { id: 'run-2' } },
      files: [
        {
          path: 'pet.ts',
          additions: 1,
          deletions: 1,
          hunks: [{ index: 0, oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ['-export const pet = 1', '+export const pet = 2'] }],
        },
      ],
    })
  })

  it('sends no diff when the run reuses the id of the latest kept set, since keeping it replaced the base', async () => {
    const store = createGenerationStore({ storage: memoryStorage(), maxCount: 4, maxMb: 10 })
    await addRun({ store, runId: 'run-1', files: { 'pet.ts': 'one\n' } })

    await expect(diffNext({ store, runId: 'run-1', files: { 'pet.ts': 'two\n' } })).resolves.toBeUndefined()
  })

  it('leaves out added, deleted and unchanged files', async () => {
    const store = createGenerationStore({ storage: memoryStorage(), maxCount: 4, maxMb: 10 })
    await addRun({ store, runId: 'run-1', files: { 'deleted.ts': 'gone\n', 'same.ts': 'same\n', 'pet.ts': 'one\n' } })

    const diff = await diffNext({ store, files: { 'added.ts': 'new\n', 'same.ts': 'same\n', 'pet.ts': 'two\n' } })

    expect(diff?.files.map((file) => file.path)).toStrictEqual(['pet.ts'])
  })

  it(`diffs at most ${MAX_DIFF_FILES} files, sorted by path`, async () => {
    const store = createGenerationStore({ storage: memoryStorage(), maxCount: 4, maxMb: 10 })
    const names = Array.from({ length: 25 }, (_, index) => `file-${String(index).padStart(2, '0')}.ts`)
    await addRun({ store, runId: 'run-1', files: Object.fromEntries(names.map((name) => [name, 'one\n'])) })

    const diff = await diffNext({ store, files: Object.fromEntries(names.toReversed().map((name) => [name, 'two\n'])) })

    expect(diff?.files.map((file) => file.path)).toStrictEqual(names.slice(0, MAX_DIFF_FILES))
  })

  it('returns undefined without an earlier set that kept its content', async () => {
    const store = createGenerationStore({ storage: memoryStorage(), maxCount: 4, maxMb: 10 })

    await expect(diffNext({ store, files: { 'pet.ts': 'one\n' } })).resolves.toBeUndefined()

    const output = await store.keep({ runId: 'run-1', files: await sourceFiles({ 'pet.ts': 'one\n' }), maxSetMb: 0 })
    await store.add({ runId: 'run-1', output })

    await expect(diffNext({ store, files: { 'pet.ts': 'two\n' } })).resolves.toBeUndefined()
  })

  it('skips the set that kept only hashes and diffs against the one before it', async () => {
    const store = createGenerationStore({ storage: memoryStorage(), maxCount: 4, maxMb: 10 })
    await addRun({ store, runId: 'run-1', files: { 'pet.ts': 'one\n' } })
    const output = await store.keep({ runId: 'run-2', files: await sourceFiles({ 'pet.ts': 'two\n' }), maxSetMb: 0 })
    await store.add({ runId: 'run-2', output })

    const diff = await diffNext({ store, files: { 'pet.ts': 'three\n' } })

    expect(diff?.base).toStrictEqual({ run: { id: 'run-1' } })
  })
})

describe('diffFiles', () => {
  it(`cuts the hunk that reaches ${MAX_DIFF_LINES} lines, keeps its header and full counts, and drops the files after it`, () => {
    const diffs = diffFiles([
      { path: 'a.ts', before: lines(300, 'old'), after: lines(300, 'new') },
      { path: 'b.ts', before: 'one\n', after: 'two\n' },
    ])

    expect(diffs).toHaveLength(1)
    const [file] = diffs
    expect(file).toMatchObject({ path: 'a.ts', additions: 300, deletions: 300 })
    expect(file!.hunks).toHaveLength(1)
    expect(file!.hunks[0]).toMatchObject({ index: 0, oldStart: 1, oldLines: 300, newStart: 1, newLines: 300 })
    expect(file!.hunks[0]!.lines).toHaveLength(MAX_DIFF_LINES)
  })

  it('takes later files while the budget lasts', () => {
    const diffs = diffFiles([
      { path: 'a.ts', before: lines(100, 'old'), after: lines(100, 'new') },
      { path: 'b.ts', before: lines(300, 'old'), after: lines(300, 'new') },
      { path: 'c.ts', before: 'one\n', after: 'two\n' },
    ])

    expect(diffs.map((file) => [file.path, file.hunks.flatMap((hunk) => hunk.lines).length])).toStrictEqual([
      ['a.ts', 200],
      ['b.ts', 200],
    ])
  })

  it('numbers each hunk by its position in the file', () => {
    const before = lines(40, 'line')
    const after = before.replace('line 2\n', 'changed 2\n').replace('line 30\n', 'changed 30\n')

    const [file] = diffFiles([{ path: 'a.ts', before, after }])

    expect(file!.hunks.map((hunk) => hunk.index)).toStrictEqual([0, 1])
    expect(file!.hunks[1]).toMatchObject({ oldStart: 28, oldLines: 7, newStart: 28, newLines: 7 })
  })

  it('skips a file over 200,000 lines on either side', () => {
    const large = '\n'.repeat(200_000)

    expect(diffFiles([{ path: 'a.ts', before: large, after: 'small\n' }])).toStrictEqual([])
  })
})
