import { mkdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { loadConfigFile } from './config.ts'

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

    expect(await loadConfigFile({ file: single, cli: {} })).toStrictEqual([{ name: 'single', root: testDir }])
    expect(await loadConfigFile({ file: fromFunction, cli: { name: 'b' } })).toStrictEqual([
      { name: 'a', root: path.join(testDir, 'sub') },
      { name: 'b', root: testDir },
    ])
  })

  test.each([
    ['null from a function', 'export default () => null\n', 'got null'],
    ['a string', "export default 'kubb'\n", 'got string'],
    ['undefined from a function', 'export default () => undefined\n', 'got undefined'],
    ['an empty array', 'export default []\n', 'got an empty array'],
    ['an array with a non-object entry', 'export default [{}, 1]\n', 'got an array with an entry that is not an object'],
  ])('throws a config diagnostic that names the file for %s', async (label, source, reason) => {
    const file = await writeConfig(`invalid-${label.replaceAll(' ', '-')}.config.ts`, source)

    await expect(loadConfigFile({ file, cli: {} })).rejects.toMatchObject({
      diagnostic: { code: 'KUBB_INVALID_CONFIG', location: { kind: 'config' }, message: expect.stringContaining(file) },
    })
    await expect(loadConfigFile({ file, cli: {} })).rejects.toThrow(reason)
  })
})
