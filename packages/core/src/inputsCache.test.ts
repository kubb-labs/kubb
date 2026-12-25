import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { INPUTS_CACHE_PATH, readRecordedInputs, writeRecordedInputs } from './inputsCache.ts'

describe('inputs cache', () => {
  const roots: Array<string> = []
  const inputs = { hash: 'a', sources: ['openapi.yaml'], files: ['gen/a.ts'], record: 'r' }

  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  })

  function project({ hasPackage = true } = {}) {
    const root = mkdtempSync(join(tmpdir(), 'kubb-cache-'))
    roots.push(root)
    // Ends the walk up at `root`, like a repository does.
    mkdirSync(join(root, '.git'))
    if (hasPackage) writeFileSync(join(root, 'package.json'), '{}')

    return { root, cache: join(root, INPUTS_CACHE_PATH) }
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
    const { root, cache } = project()
    const nested = join(root, 'apps', 'web')
    mkdirSync(nested, { recursive: true })
    await writeRecordedInputs({ root: nested, name: 'api', inputs })

    expect(Object.keys((JSON.parse(readFileSync(cache, 'utf8')) as { inputs: object }).inputs)).toStrictEqual(['apps/web:api'])
    expect(await readRecordedInputs({ root, name: 'api' })).toBeUndefined()
    expect(await readRecordedInputs({ root: nested, name: 'api' })).toStrictEqual(inputs)
  })

  it.each([
    ['a file that is not JSON', 'not json'],
    ['another version', JSON.stringify({ version: 0, inputs: { ':api': inputs } })],
    ['an entry that is not a record of inputs', JSON.stringify({ version: 1, inputs: { ':api': { hash: 'a' } } })],
  ])('reads nothing from %s', async (_name, text) => {
    const { root, cache } = project()
    mkdirSync(join(cache, '..'), { recursive: true })
    writeFileSync(cache, text)

    expect(await readRecordedInputs({ root, name: 'api' })).toBeUndefined()
  })

  it('records nothing without a package.json', async () => {
    const { root } = project({ hasPackage: false })
    await writeRecordedInputs({ root, name: 'api', inputs })

    expect(await readRecordedInputs({ root, name: 'api' })).toBeUndefined()
  })
})
