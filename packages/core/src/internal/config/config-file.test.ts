import { mkdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { loadConfigFile } from './config-file.ts'
import { loadModule } from '@internals/utils'

const testDir = path.join(os.tmpdir(), 'kubb-test-config')

beforeAll(async () => {
  await mkdir(testDir, { recursive: true })
})

afterAll(async () => {
  await rm(testDir, { recursive: true, force: true })
})

async function writeConfig(name: string, source: string): Promise<string> {
  const file = path.join(testDir, name)
  await writeFile(file, source)
  return file
}

describe('loadConfigFile', () => {
  test('returns a single config and a function config as a list with a resolved root', async () => {
    const single = await writeConfig('single.config.ts', "export default { name: 'single' }\n")
    const fromFunction = await writeConfig('function.config.ts', "export default (cli) => [{ name: 'a', root: 'sub' }, { name: cli.name }]\n")

    expect(await loadConfigFile({ loadModule, file: single, cli: {} })).toStrictEqual([{ name: 'single', root: testDir, plugins: [] }])
    expect(await loadConfigFile({ loadModule, file: fromFunction, cli: { name: 'b' } })).toStrictEqual([
      { name: 'a', root: path.join(testDir, 'sub'), plugins: [] },
      { name: 'b', root: testDir, plugins: [] },
    ])
  })

  test.each([
    ['null from a function', 'export default () => null\n', 'got null'],
    ['an empty array', 'export default []\n', 'got an empty array'],
    ['an array with a non-object entry', 'export default [{}, 1]\n', 'got an array with an entry that is not an object'],
  ])('throws a config diagnostic that names the file for %s', async (label, source, reason) => {
    const file = await writeConfig(`invalid-${label.replaceAll(' ', '-')}.config.ts`, source)

    await expect(loadConfigFile({ loadModule, file, cli: {} })).rejects.toMatchObject({
      diagnostic: { code: 'KUBB_INVALID_CONFIG', location: { kind: 'config' }, message: expect.stringContaining(file) },
    })
    await expect(loadConfigFile({ loadModule, file, cli: {} })).rejects.toThrow(reason)
  })
})
