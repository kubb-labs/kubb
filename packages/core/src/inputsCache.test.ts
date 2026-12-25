import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readRecordedInputs, writeRecordedInputs } from './inputsCache.ts'
import { resolveCacheDir } from './storages/cacheStorage.ts'

describe('inputs cache', () => {
  const roots: Array<string> = []
  const inputs = { hash: 'a', sources: ['openapi.yaml'], files: ['gen/a.ts'], record: 'r' }

  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  })

  function project({ hasPackage = true, hasNodeModules = true } = {}) {
    const root = mkdtempSync(join(tmpdir(), 'kubb-cache-'))
    // Ends the walk up at `root`, like a repository does.
    mkdirSync(join(root, '.git'))
    if (hasPackage) writeFileSync(join(root, 'package.json'), '{}')
    if (hasNodeModules) mkdirSync(join(root, 'node_modules'))
    const dir = join(resolveCacheDir(root), 'inputs')
    // The cache of a project without `node_modules` is in the OS temp directory.
    roots.push(root, resolveCacheDir(root))

    return { root, dir, files: () => readdirSync(dir).map((name) => join(dir, name)) }
  }

  it('reads back the inputs of each config, and drops a record that cannot be made', async () => {
    const { root } = project()
    await writeRecordedInputs({ root, name: 'api', inputs })
    await writeRecordedInputs({ root, name: 'admin', inputs: { ...inputs, hash: 'b' } })

    expect(await readRecordedInputs({ root, name: 'api' })).toStrictEqual(inputs)

    await writeRecordedInputs({ root, name: 'api', inputs: null })

    expect(await readRecordedInputs({ root, name: 'api' })).toBeUndefined()
    expect(await readRecordedInputs({ root, name: 'admin' })).toStrictEqual({ ...inputs, hash: 'b' })
  })

  it('keeps the roots that share a package.json apart', async () => {
    const { root, files } = project()
    const nested = join(root, 'apps', 'web')
    mkdirSync(nested, { recursive: true })
    await writeRecordedInputs({ root: nested, name: 'api', inputs })

    expect(files()).toHaveLength(1)
    expect(await readRecordedInputs({ root, name: 'api' })).toBeUndefined()
    expect(await readRecordedInputs({ root: nested, name: 'api' })).toStrictEqual(inputs)
  })

  it('keeps every record when several configs are recorded at once', async () => {
    const { root, files } = project()
    const names = Array.from({ length: 20 }, (_value, index) => `config-${index}`)
    await Promise.all(names.map((name) => writeRecordedInputs({ root, name, inputs: { ...inputs, hash: name } })))

    expect(await Promise.all(names.map(async (name) => (await readRecordedInputs({ root, name }))?.hash))).toStrictEqual(names)
    expect(files().every((file) => file.endsWith('.json'))).toBe(true)
  })

  it.each([
    ['a file that is not JSON', () => 'not json'],
    ['another version', (key: string) => JSON.stringify({ version: 0, key, inputs })],
    ['the record of another config', () => JSON.stringify({ version: 1, key: JSON.stringify(['', 'admin']), inputs })],
    ['a record that is not a hash with its sources and files', (key: string) => JSON.stringify({ version: 1, key, inputs: { hash: 'a' } })],
  ])('reads nothing from %s', async (_name, text) => {
    const { root, files } = project()
    await writeRecordedInputs({ root, name: 'api', inputs })
    writeFileSync(files()[0]!, text(JSON.stringify(['', 'api'])))

    expect(await readRecordedInputs({ root, name: 'api' })).toBeUndefined()
  })

  it('keeps a root with a colon in its path apart from a name with one', async () => {
    const { root } = project()
    await writeRecordedInputs({ root: join(root, 'a'), name: 'b:c', inputs })

    expect(await readRecordedInputs({ root: join(root, 'a:b'), name: 'c' })).toBeUndefined()
  })

  it('records in the OS temp directory for a project without node_modules, and creates none', async () => {
    const { root } = project({ hasNodeModules: false })
    await writeRecordedInputs({ root, name: 'api', inputs })

    expect(await readRecordedInputs({ root, name: 'api' })).toStrictEqual(inputs)
    expect(existsSync(join(root, 'node_modules'))).toBe(false)
  })

  it('records nothing without a package.json', async () => {
    const { root } = project({ hasPackage: false })
    await writeRecordedInputs({ root, name: 'api', inputs })

    expect(await readRecordedInputs({ root, name: 'api' })).toBeUndefined()
  })
})
