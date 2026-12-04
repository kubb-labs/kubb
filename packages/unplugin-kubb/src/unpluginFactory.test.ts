import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { createMockedAdapter } from '@kubb/core/mocks'
import { defineExtension, memoryStorage, type UserConfig } from '@kubb/core'
import { describe, expect, test, vi } from 'vitest'
import type { UnpluginBuildContext, UnpluginOptions } from 'unplugin'
import { unpluginFactory } from './unpluginFactory.ts'

/** The plugin that runs the Kubb build, the first of the two the factory returns. */
function getPluginOptions(options: Array<UnpluginOptions>) {
  const [plugin] = Array.isArray(options) ? options : [options]
  if (!plugin) throw new Error('Expected an unplugin option')

  return plugin
}

// unplugin@3's UnpluginContextMeta requires a `versions` map alongside `framework`.
const viteMeta = { framework: 'vite', versions: {} } as const

function createBuildContext(): UnpluginBuildContext {
  return {
    addWatchFile: vi.fn(),
    emitFile: vi.fn(),
    getWatchFiles: vi.fn(() => []),
    parse: vi.fn(),
  }
}

function createConfig(setup: () => void) {
  const plugin = defineExtension({
    kind: 'plugin',
    meta: { name: 'plugin' },
    hooks: { 'kubb:plugin:setup': setup },
  })()

  return {
    input: 'https://example.com/openapi.json',
    output: { path: './gen' },
    adapter: createMockedAdapter(),
    plugins: [plugin],
    storage: memoryStorage(),
  } satisfies UserConfig
}

describe('unpluginFactory', () => {
  test('prints the cli summary of a failed generation when the input cannot be read', async () => {
    using log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const config = {
      input: './missing.yaml',
      output: { path: './gen' },
      adapter: createMockedAdapter({
        async parse() {
          throw new Error('Cannot read the file set as `input`')
        },
      }),
      storage: memoryStorage(),
    } satisfies UserConfig
    const pluginOptions = getPluginOptions(unpluginFactory({ config }, viteMeta))

    await expect(pluginOptions.buildStart?.call(createBuildContext())).rejects.toThrow('[unplugin-kubb]')

    const lines = log.mock.calls.map(([line]) => stripVTControlCharacters(String(line)).trim())
    expect(lines).toContain('✗ Generation failed · 1 error')
    expect(lines.some((line) => line.startsWith('Finished in ') && line.includes('1 of 1 plugin not run'))).toBe(true)
  })

  test('fails the host build when the config is missing and no kubb.config.ts exists', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'unplugin-kubb-'))
    using _cwd = vi.spyOn(process, 'cwd').mockReturnValue(root)
    const pluginOptions = getPluginOptions(unpluginFactory(undefined, viteMeta))

    await expect(pluginOptions.buildStart?.call(createBuildContext())).rejects.toThrow('[unplugin-kubb] Config is not set')
    await fs.rm(root, { recursive: true, force: true })
  })

  test('warns at the start when a kubb.config.ts exists but does not load, and stays quiet when there is none', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'unplugin-kubb-'))
    using _cwd = vi.spyOn(process, 'cwd').mockReturnValue(root)
    using warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const importPlugin = () => unpluginFactory(undefined, viteMeta)[1]!

    await importPlugin().buildStart?.call(createBuildContext())
    expect(warn).not.toHaveBeenCalled()

    await fs.writeFile(path.join(root, 'kubb.config.ts'), "throw new Error('Broken config')\n")
    await importPlugin().buildStart?.call(createBuildContext())

    const printed = warn.mock.calls.flat().join('\n')
    expect(printed).toContain('[unplugin-kubb] Could not load the Kubb config.')
    expect(printed).toContain('Broken config')
    await fs.rm(root, { recursive: true, force: true })
  })

  test('loads kubb.config.ts when the config option is not set', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'unplugin-kubb-'))
    using _cwd = vi.spyOn(process, 'cwd').mockReturnValue(root)
    // A config without `input` skips generation, so a load error is the only way this fails.
    await fs.writeFile(path.join(root, 'kubb.config.ts'), "globalThis.__kubbConfigLoaded = true\nexport default { output: { path: './gen' } }\n")
    const pluginOptions = getPluginOptions(unpluginFactory(undefined, viteMeta))

    await pluginOptions.buildStart?.call(createBuildContext())

    expect((globalThis as { __kubbConfigLoaded?: boolean }).__kubbConfigLoaded).toBe(true)
    await fs.rm(root, { recursive: true, force: true })
  })

  test('resolves a relative root from the folder of the kubb.config.ts it finds', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'unplugin-kubb-'))
    await fs.mkdir(path.join(root, 'specs'))
    await fs.mkdir(path.join(root, 'web'))
    await fs.writeFile(path.join(root, 'specs', 'pet.openapi.yaml'), 'openapi: 3.0.0\ninfo: { title: Pets, version: 1.0.0 }\npaths: {}\n')
    await fs.writeFile(path.join(root, 'kubb.config.ts'), "export default { root: './specs', input: './pet.openapi.yaml', output: { path: './gen' } }\n")
    // The bundler runs in a subfolder, so a root resolved from cwd would miss the spec.
    using _cwd = vi.spyOn(process, 'cwd').mockReturnValue(path.join(root, 'web'))
    const pluginOptions = getPluginOptions(unpluginFactory(undefined, viteMeta))

    await expect(pluginOptions.buildStart?.call(createBuildContext())).resolves.toBeUndefined()
    await fs.rm(root, { recursive: true, force: true })
  })

  test('compares the specs of a kubb.config.ts array that sets shared, and warns about a schema they define differently', async () => {
    using _log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    using warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'unplugin-kubb-'))
    using _cwd = vi.spyOn(process, 'cwd').mockReturnValue(root)
    const spec = (season: string) =>
      JSON.stringify({
        openapi: '3.0.3',
        info: { title: season, version: '1' },
        paths: {},
        components: { schemas: { Season: { type: 'string', enum: [season] } } },
      })
    await fs.writeFile(path.join(root, 'winter.json'), spec('winter'))
    await fs.writeFile(path.join(root, 'summer.json'), spec('summer'))
    await fs.writeFile(
      path.join(root, 'kubb.config.ts'),
      `export default ['winter', 'summer'].map((season) => ({ input: \`./\${season}.json\`, output: { path: \`./gen/\${season}\` }, shared: { path: './gen/common' } }))\n`,
    )
    const pluginOptions = getPluginOptions(unpluginFactory(undefined, viteMeta))

    await pluginOptions.buildStart?.call(createBuildContext())

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[unplugin-kubb] The specs define these schemas differently: Season.'))
    await fs.rm(root, { recursive: true, force: true })
  })

  test('skips the build for a config without input, used only for spec imports', async () => {
    const setup = vi.fn()
    const { input: _input, ...config } = createConfig(setup)
    const pluginOptions = getPluginOptions(unpluginFactory({ config }, viteMeta))

    await pluginOptions.buildStart?.call(createBuildContext())

    expect(setup).not.toHaveBeenCalled()
  })

  test('generates once when the host starts several builds with one instance', async () => {
    const setup = vi.fn()
    const pluginOptions = getPluginOptions(unpluginFactory({ config: createConfig(setup) }, viteMeta))
    const buildStart = () => pluginOptions.buildStart?.call(createBuildContext())

    await Promise.all([buildStart(), buildStart()])
    await buildStart()

    expect(setup).toHaveBeenCalledTimes(1)
  })

  test('retries generation on the next build after a failed run', async () => {
    const setup = vi.fn().mockImplementationOnce(() => {
      throw new Error('setup failed')
    })
    const pluginOptions = getPluginOptions(unpluginFactory({ config: createConfig(setup) }, viteMeta))

    await expect(pluginOptions.buildStart?.call(createBuildContext())).rejects.toThrow('[unplugin-kubb]')
    await pluginOptions.buildStart?.call(createBuildContext())

    expect(setup).toHaveBeenCalledTimes(2)
  })
})
