import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { findConfigFile } from '@internals/shared'
import { loadConfigs } from './config.ts'

describe('loadConfigs', () => {
  let dir: string

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  /** Writes a config module that records the given name, so a test can tell which file was loaded. */
  async function writeConfig(file: string, name: string = file): Promise<string> {
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, `export default { name: ${JSON.stringify(name)}, root: '.', input: './pets.yaml', output: { path: './gen' } }\n`)
    return file
  }

  it('loads an explicit ESM config path and defaults plugins to an empty array', async () => {
    dir = await mkdtemp(join(tmpdir(), 'kubb-cfg-'))
    const configPath = await writeConfig(join(dir, 'kubb.config.mjs'))

    const { configPath: resolved, configs } = await loadConfigs({ configPath })

    expect(resolved).toBe(configPath)
    expect(configs).toHaveLength(1)
    expect(configs[0]?.plugins).toStrictEqual([])
  })

  it('calls a config function with the CLI options', async () => {
    dir = await mkdtemp(join(tmpdir(), 'kubb-cfg-'))
    const configPath = join(dir, 'kubb.config.mjs')
    await writeFile(configPath, `export default ({ input }) => ({ root: '.', input, output: { path: './gen' } })\n`)

    const { configs } = await loadConfigs({ configPath, input: './from-cli.yaml' })

    expect(configs[0]).toMatchObject({ input: './from-cli.yaml' })
  })

  it('passes the reporters selected with --reporter to a config function', async () => {
    dir = await mkdtemp(join(tmpdir(), 'kubb-cfg-'))
    const configPath = join(dir, 'kubb.config.mjs')
    await writeFile(configPath, `export default ({ reporters }) => ({ name: String(reporters), root: '.', input: './pets.yaml', output: { path: './gen' } })\n`)

    expect((await loadConfigs({ configPath, reporters: ['json', 'file'] })).configs[0]?.name).toBe('json,file')
    expect((await loadConfigs({ configPath })).configs[0]?.name).toBe('undefined')
  })

  it('throws a clear error when no config is found', async () => {
    dir = await mkdtemp(join(tmpdir(), 'kubb-cfg-'))

    using _cwd = vi.spyOn(process, 'cwd').mockReturnValue(dir)

    await expect(loadConfigs({ configPath: join(dir, 'missing.config.ts') })).rejects.toThrow(/Config/)
    await expect(loadConfigs({})).rejects.toThrow('No Kubb config found')
    await expect(loadConfigs({})).rejects.toMatchObject({ diagnostic: { code: 'KUBB_CONFIG_NOT_FOUND' } })
  })

  it('wraps a config that fails to load', async () => {
    dir = await mkdtemp(join(tmpdir(), 'kubb-cfg-'))
    const configPath = join(dir, 'kubb.config.mjs')
    await writeFile(configPath, `throw new Error('boom')\n`)

    await expect(loadConfigs({ configPath })).rejects.toThrow(`Config failed loading: ${configPath}`)
    await expect(loadConfigs({ configPath })).rejects.toMatchObject({ diagnostic: { code: 'KUBB_CONFIG_FAILED' } })
  })

  it.each([
    { file: 'kubb.config.mjs', label: 'kubb.config in cwd' },
    { file: '.kubbrc.mjs', label: '.kubbrc in cwd' },
    { file: '.config/kubb.config.mjs', label: 'kubb.config in .config/' },
    { file: 'configs/kubb.config.mjs', label: 'kubb.config in configs/' },
  ])('finds $label', async ({ file }) => {
    dir = await mkdtemp(join(tmpdir(), 'kubb-cfg-'))
    const configPath = await writeConfig(join(dir, file))
    using _cwd = vi.spyOn(process, 'cwd').mockReturnValue(dir)

    // A config in .config/ or configs/ belongs to the folder above it.
    await expect(loadConfigs({})).resolves.toMatchObject({ configPath, configs: [{ root: dir }] })
  })

  it('walks up to a parent directory, and so does findConfigFile', async () => {
    dir = await mkdtemp(join(tmpdir(), 'kubb-cfg-'))
    const configPath = await writeConfig(join(dir, 'kubb.config.mjs'))
    const cwd = join(dir, 'packages', 'api')
    await mkdir(cwd, { recursive: true })
    using _cwd = vi.spyOn(process, 'cwd').mockReturnValue(cwd)

    await expect(loadConfigs({})).resolves.toMatchObject({ configPath, configs: [{ root: dir }] })
    expect(findConfigFile(cwd)).toBe(configPath)
  })

  it('resolves a missing root to the folder of the config, not the cwd', async () => {
    dir = await mkdtemp(join(tmpdir(), 'kubb-cfg-'))
    const configPath = join(dir, 'kubb.config.mjs')
    await writeFile(configPath, `export default [{ input: './pets.yaml', output: { path: './gen' } }, { root: './api', output: { path: './gen' } }]\n`)
    using _cwd = vi.spyOn(process, 'cwd').mockReturnValue(tmpdir())

    const { configs } = await loadConfigs({ configPath })

    expect(configs.map((config) => config.root)).toStrictEqual([dir, join(dir, 'api')])
  })

  it('prefers the nearest directory, then .kubbrc over kubb.config, then the extension order', async () => {
    dir = await mkdtemp(join(tmpdir(), 'kubb-cfg-'))
    const cwd = join(dir, 'packages', 'api')
    await writeConfig(join(dir, '.kubbrc.ts'), 'parent')
    const nearest = await writeConfig(join(cwd, 'configs', 'kubb.config.mjs'), 'nearest')
    using _cwd = vi.spyOn(process, 'cwd').mockReturnValue(cwd)

    await expect(loadConfigs({})).resolves.toMatchObject({ configPath: nearest, configs: [{ name: 'nearest' }] })

    const rc = await writeConfig(join(cwd, '.kubbrc.cjs'), 'rc')
    await writeConfig(join(cwd, 'kubb.config.ts'), 'config')
    await expect(loadConfigs({})).resolves.toMatchObject({ configPath: rc })

    const ts = await writeConfig(join(cwd, '.kubbrc.ts'), 'ts')
    await expect(loadConfigs({})).resolves.toMatchObject({ configPath: ts })
  })
})
