import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type Config, Hookable, type KubbHooks } from '@kubb/core'
import { createFileChangeTracker } from './fileChanges.ts'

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

describe('FileChangeTracker', () => {
  /** A tracker, and `run`, which sends the hooks of one generation and writes its files in between, the way core does. */
  function track() {
    const hooks = new Hookable<KubbHooks>()
    const tracker = createFileChangeTracker(hooks)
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

    expect(await tracker.changesOf(config)).toStrictEqual({
      files: [
        { path: join(root, 'gen/old.ts'), status: 'deleted' },
        { path: join(root, 'gen/pet.ts'), status: 'modified' },
        { path: join(root, 'gen/toy.ts'), status: 'added' },
      ],
      unchanged: 1,
    })
  })

  it('compares what a formatter left on disk, also for a file outside the output folder', async () => {
    await seed({ 'gen/pet.ts': 'pet;\n', 'client.ts': 'client = 1;\n' })
    const config = { root, output: { path: 'gen', clean: true, format: 'oxfmt' } } as Config
    const { tracker, run } = track()

    await run({ config, files: { 'gen/pet.ts': 'pet', 'client.ts': 'client = 2' }, format: (source) => `${source};\n` })

    expect(await tracker.changesOf(config)).toStrictEqual({
      files: [{ path: join(root, 'client.ts'), status: 'modified' }],
      unchanged: 1,
    })
  })

  it('compares with the old files of a run that does not clean', async () => {
    await seed({ 'gen/old.ts': 'old', 'gen/pet.ts': 'a\n', 'client.ts': 'client\n' })
    const config = { root, output: { path: 'gen' } } as Config
    const { tracker, run } = track()

    await run({ config, files: { 'gen/pet.ts': 'b', 'client.ts': 'client', 'gen/toy.ts': 'toy' } })

    expect(await tracker.changesOf(config)).toStrictEqual({
      files: [
        { path: join(root, 'gen/pet.ts'), status: 'modified' },
        { path: join(root, 'gen/toy.ts'), status: 'added' },
      ],
      unchanged: 1,
    })
  })

  it('compares a config before the next one writes the same file', async () => {
    const configs = ['first', 'second'].map((name) => ({ name, root, output: { path: 'gen', clean: true, format: 'oxfmt' } }) as Config)
    const { tracker, run } = track()

    for (const config of configs) await run({ config, files: { 'gen/pet.ts': config.name! } })

    // The terminal asks for the changes late, once the second config wrote its file too.
    const changes = await Promise.all(configs.map((config) => tracker.changesOf(config)))
    expect(changes.map((change) => change?.files.map((file) => file.status))).toStrictEqual([['added'], ['modified']])
  })

  it('reports no changes for a run that writes nothing', async () => {
    const config = { root, output: { path: 'gen', write: false } } as Config
    const { tracker, run } = track()

    await run({ config, files: { 'gen/pet.ts': 'export {}' } })

    expect(await tracker.changesOf(config)).toBeUndefined()
  })
})
