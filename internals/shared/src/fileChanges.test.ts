import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type Config, Hookable, type KubbHooks } from '@kubb/core'
import { createFileChangeTracker, diffWithDisk } from './fileChanges.ts'

let root: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'kubb-file-changes-'))
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

/** Writes `files` below the root, keyed by relative path. */
async function seed(files: Record<string, string>): Promise<void> {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true })
    await writeFile(join(root, path), text)
  }
}

/** Compares `generated`, keyed by absolute path, with the files below the root. */
function diff({ generated, clean = false }: { generated: Record<string, string>; clean?: boolean }) {
  return diffWithDisk({
    root,
    cleanDir: clean ? join(root, 'gen') : undefined,
    paths: new Set(Object.keys(generated)),
    readGenerated: (path) => generated[path] ?? null,
  })
}

describe('diffWithDisk', () => {
  it('compares each generated file with disk, and lists the files `clean` would delete', async () => {
    await seed({ 'gen/pet.ts': 'a\nb\nc', 'gen/tag.ts': 'same', 'gen/legacy.ts': 'old\n', 'gen/.kubb/fetch.ts': '\n\nd' })
    const generated = { [join(root, 'gen/pet.ts')]: 'a\nB\nc\nd', [join(root, 'gen/tag.ts')]: 'same', [join(root, 'gen/toy.ts')]: 'new' }

    expect(await diff({ generated, clean: true })).toStrictEqual({
      files: [
        { path: 'gen/.kubb/fetch.ts', status: 'deleted', additions: 0, deletions: 3 },
        { path: 'gen/legacy.ts', status: 'deleted', additions: 0, deletions: 1 },
        { path: 'gen/pet.ts', status: 'modified', additions: 2, deletions: 1 },
        { path: 'gen/toy.ts', status: 'added', additions: 1, deletions: 0 },
      ],
      unchanged: 1,
      fromLockfile: 0,
    })
    expect((await diff({ generated })).files.map((file) => file.status)).toStrictEqual(['modified', 'added'])
  })

  it('matches a generated path whatever separator a plugin recorded it with', async () => {
    await seed({ 'gen/index.ts': 'export {}\n', 'gen/pet.ts': 'export {}\n', 'gen/extra.ts': 'export {}\n' })
    // The barrel plugin records POSIX paths, other plugins the native form.
    const generated = { [join(root, 'gen/index.ts').replaceAll('\\', '/')]: 'export {}', [join(root, 'gen/pet.ts').replaceAll('/', '\\')]: 'export {}' }

    const { files, unchanged } = await diff({ generated, clean: true })

    expect(files.map((file) => file.path)).toStrictEqual(['gen/extra.ts'])
    expect(unchanged).toBe(2)
  })
})

describe('FileChangeTracker', () => {
  /** A tracker, and `run`, which sends the hooks of one generation and writes its files in between, the way core does. */
  function track() {
    const hooks = new Hookable<KubbHooks>()
    const tracker = createFileChangeTracker({ hooks, enabled: true })
    async function run({ config, files, format = (source) => source }: { config: Config; files: Record<string, string>; format?: (source: string) => string }) {
      await hooks.callHook('kubb:plugins:done', { config, files: Object.keys(files).map((path) => ({ path: join(root, path) })) } as never)
      if (config.output.clean) await rm(join(root, 'gen'), { recursive: true, force: true })
      for (const [path, source] of Object.entries(files)) {
        await hooks.callHook('kubb:file:processed', { file: { path: join(root, path), text: source } } as never)
        await seed({ [path]: format(source) })
      }
    }

    return { tracker, run }
  }

  it('lists the files a cleaned run adds, changes, and deletes, and counts the rest as unchanged', async () => {
    await seed({ 'gen/old.ts': 'export {}\n', 'gen/pet.ts': 'a\n', 'gen/tag.ts': 'tag\n' })
    const config = { root, output: { path: 'gen', clean: true } } as Config
    const { tracker, run } = track()

    await run({ config, files: { 'gen/pet.ts': 'b', 'gen/tag.ts': 'tag', 'gen/toy.ts': 'toy' } })
    const generation = tracker.take(config)

    expect(await generation?.changes()).toStrictEqual({
      files: [
        { path: join(root, 'gen/old.ts'), status: 'deleted' },
        { path: join(root, 'gen/pet.ts'), status: 'modified' },
        { path: join(root, 'gen/toy.ts'), status: 'added' },
      ],
      unchanged: 1,
      fromLockfile: 0,
    })
    expect(tracker.take(config)).toBeUndefined()
  })

  it('compares what a formatter left on disk, also for a file outside the output folder', async () => {
    await seed({ 'gen/pet.ts': 'pet;\n', 'client.ts': 'client = 1;\n' })
    const config = { root, output: { path: 'gen', clean: true, format: 'oxfmt' } } as Config
    const { tracker, run } = track()

    await run({ config, files: { 'gen/pet.ts': 'pet', 'client.ts': 'client = 2' }, format: (source) => `${source};\n` })

    expect(await tracker.take(config)?.changes()).toStrictEqual({
      files: [{ path: join(root, 'client.ts'), status: 'modified' }],
      unchanged: 1,
      fromLockfile: 0,
    })
  })

  it('compares with the old files of a run that does not clean', async () => {
    await seed({ 'gen/old.ts': 'old', 'gen/pet.ts': 'a\n', 'client.ts': 'client\n' })
    const config = { root, output: { path: 'gen' } } as Config
    const { tracker, run } = track()

    await run({ config, files: { 'gen/pet.ts': 'b', 'client.ts': 'client', 'gen/toy.ts': 'toy' } })

    expect(await tracker.take(config)?.changes()).toStrictEqual({
      files: [
        { path: join(root, 'gen/pet.ts'), status: 'modified' },
        { path: join(root, 'gen/toy.ts'), status: 'added' },
      ],
      unchanged: 1,
      fromLockfile: 0,
    })
  })

  it('compares a config before the next one writes the same file', async () => {
    const configs = ['first', 'second'].map((name) => ({ name, root, output: { path: 'gen', clean: true, format: 'oxfmt' } }) as Config)
    const { tracker, run } = track()

    for (const config of configs) await run({ config, files: { 'gen/pet.ts': config.name! } })

    // The terminal asks for the changes late, once the second config wrote its file too.
    const changes = await Promise.all(configs.map((config) => tracker.take(config)?.changes()))
    expect(changes.map((change) => change?.files.map((file) => file.status))).toStrictEqual([['added'], ['modified']])
  })

  it('hands over the printed text of a run that writes nothing', async () => {
    const config = { root, output: { path: 'gen', write: false } } as Config
    const { tracker, run } = track()

    await run({ config, files: { 'gen/pet.ts': 'export {}' } })

    expect(tracker.take(config)?.texts).toStrictEqual(new Map([[join(root, 'gen/pet.ts'), 'export {}']]))
  })
})
