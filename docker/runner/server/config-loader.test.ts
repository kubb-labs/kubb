import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createConfigLoader } from './config-loader.ts'

describe('createConfigLoader', () => {
  let dir: string | undefined

  afterEach(() => {
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
      dir = undefined
    }
  })

  it('throws an actionable error when the config file cannot be found', async () => {
    const missingFile = join(tmpdir(), 'kubb-runner-does-not-exist', 'kubb.config.ts')

    await expect(createConfigLoader({ configPath: missingFile, root: tmpdir() }).load()).rejects.toMatchObject({
      message: expect.stringMatching(/^Config failed loading: No Kubb config found at .*KUBB_RUNNER_CONFIG/),
    })
  })

  it('resolves a config exported as a function', async () => {
    dir = mkdtempSync(join(tmpdir(), 'kubb-runner-'))
    const configFile = join(dir, 'kubb.config.ts')
    writeFileSync(configFile, `export default () => ({ input: 'api.yaml', output: { path: './gen' } })`)

    await expect(createConfigLoader({ configPath: configFile, root: dir }).load()).resolves.toMatchObject([{ input: 'api.yaml' }])
  })

  it('returns every config when the file exports an array', async () => {
    dir = mkdtempSync(join(tmpdir(), 'kubb-runner-'))
    const configFile = join(dir, 'kubb.config.ts')
    writeFileSync(configFile, `export default [{ name: 'first', output: { path: './a' } }, { name: 'second', output: { path: './b' } }]`)

    await expect(createConfigLoader({ configPath: configFile, root: dir }).load()).resolves.toMatchObject([
      { name: 'first', plugins: [] },
      { name: 'second', plugins: [] },
    ])
  })

  it('resolves root from the project folder, not from the folder of the config', async () => {
    dir = mkdtempSync(join(tmpdir(), 'kubb-runner-'))
    mkdirSync(join(dir, 'nested'))
    const configFile = join(dir, 'nested', 'kubb.config.ts')
    writeFileSync(configFile, `export default [{ name: 'first' }, { name: 'second', root: './app' }]`)

    await expect(createConfigLoader({ configPath: configFile, root: dir }).load()).resolves.toMatchObject([
      { name: 'first', root: dir },
      { name: 'second', root: join(dir, 'app') },
    ])
  })

  it('throws when the file exports no config', async () => {
    dir = mkdtempSync(join(tmpdir(), 'kubb-runner-'))
    const configFile = join(dir, 'kubb.config.ts')
    writeFileSync(configFile, 'export default []')

    await expect(createConfigLoader({ configPath: configFile, root: dir }).load()).rejects.toThrow('must export a config object')
  })

  it('reloads a .js config after it changed on disk', async () => {
    dir = mkdtempSync(join(tmpdir(), 'kubb-runner-'))
    const configFile = join(dir, 'kubb.config.js')
    writeFileSync(configFile, `export default { input: 'v1.yaml' }`)
    await expect(createConfigLoader({ configPath: configFile, root: dir }).load()).resolves.toMatchObject([{ input: 'v1.yaml' }])

    // A save within the same millisecond keeps the mtime, so the second write is dated later.
    writeFileSync(configFile, `export default { input: 'v2.yaml' }`)
    utimesSync(configFile, new Date(), new Date(Date.now() + 1000))

    await expect(createConfigLoader({ configPath: configFile, root: dir }).load()).resolves.toMatchObject([{ input: 'v2.yaml' }])
  })

  it('throws an actionable error when the config imports an uninstalled package', async () => {
    dir = mkdtempSync(join(tmpdir(), 'kubb-runner-'))
    const configFile = join(dir, 'kubb.config.ts')
    writeFileSync(configFile, `import { pluginDoesNotExist } from '@kubb/plugin-does-not-exist'\nexport default { plugins: [pluginDoesNotExist()] }`)

    await expect(createConfigLoader({ configPath: configFile, root: dir }).load()).rejects.toMatchObject({
      message: expect.stringContaining('Config failed loading: Kubb config at'),
    })
    await expect(createConfigLoader({ configPath: configFile, root: dir }).load()).rejects.toThrow(
      'imports "@kubb/plugin-does-not-exist", which is not installed',
    )
  })
})
