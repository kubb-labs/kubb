import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { createMockedAdapter } from '@kubb/core/testing'
import { defineExtension, type UserConfig } from '@kubb/core'
import { describe, expect, onTestFinished, test, vi } from 'vitest'
import type { UnpluginBuildContext, UnpluginOptions } from 'unplugin'
import { generateOnce, unpluginFactory } from './unplugin-factory.ts'

/** The plugin that runs the generation, the first of the two the factory returns. */
function getPluginOptions(options: Array<UnpluginOptions>) {
  const [plugin] = options
  if (!plugin) throw new Error('Expected an unplugin option')

  return plugin
}

/** A temp folder that is removed when the test ends, whether it passes or not. */
async function createRoot(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'unplugin-kubb-'))
  onTestFinished(() => fs.rm(root, { recursive: true, force: true }))

  return root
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
    setup,
  })()

  return {
    input: 'https://example.com/openapi.json',
    output: { path: './gen', write: false },
    adapter: createMockedAdapter(),
    plugins: [plugin],
  } satisfies UserConfig
}

describe('unpluginFactory', () => {
  test('prints the cli summary of a failed generation when the input cannot be read', async () => {
    using log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const config = {
      input: './missing.yaml',
      output: { path: './gen', write: false },
      adapter: createMockedAdapter({
        async parse() {
          throw new Error('Cannot read the file set as `input`')
        },
      }),
      // No plugin is added by default, so the config brings the one the summary counts as not run.
      plugins: [defineExtension({ kind: 'plugin', meta: { name: 'plugin' }, setup: () => undefined })()],
    } satisfies UserConfig
    const pluginOptions = getPluginOptions(unpluginFactory({ config }, viteMeta))

    await expect(pluginOptions.buildStart?.call(createBuildContext())).rejects.toThrow('[unplugin-kubb]')

    const lines = log.mock.calls.map(([line]) => stripVTControlCharacters(String(line)).trim())
    expect(lines).toContain('✗ Generation failed · 1 error')
    expect(lines.some((line) => line.startsWith('Finished in ') && line.includes('1 of 1 plugin not run'))).toBe(true)
  })

  test('fails the host build when the config is missing and no kubb.config.ts exists', async () => {
    const root = await createRoot()
    using _cwd = vi.spyOn(process, 'cwd').mockReturnValue(root)
    const pluginOptions = getPluginOptions(unpluginFactory(undefined, viteMeta))

    await expect(pluginOptions.buildStart?.call(createBuildContext())).rejects.toThrow('[unplugin-kubb] Config is not set')
  })

  test('resolves a relative root from the folder of the kubb.config.ts it finds', async () => {
    const root = await createRoot()
    await fs.mkdir(path.join(root, 'specs'))
    await fs.mkdir(path.join(root, 'web'))
    await fs.writeFile(path.join(root, 'specs', 'pet.openapi.yaml'), 'openapi: 3.0.0\ninfo: { title: Pets, version: 1.0.0 }\npaths: {}\n')
    await fs.writeFile(path.join(root, 'kubb.config.ts'), "export default { root: './specs', input: './pet.openapi.yaml', output: { path: './gen' } }\n")
    // The bundler runs in a subfolder, so a root resolved from cwd would miss the spec.
    using _cwd = vi.spyOn(process, 'cwd').mockReturnValue(path.join(root, 'web'))
    const pluginOptions = getPluginOptions(unpluginFactory(undefined, viteMeta))

    await expect(pluginOptions.buildStart?.call(createBuildContext())).resolves.toBeUndefined()
  })

  test('compares the specs of a kubb.config.ts array that sets shared, and warns about a schema they define differently', async () => {
    using _log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    using warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const root = await createRoot()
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
  })

  test('skips the generation for a config without input, used only for spec imports', async () => {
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

  test('names the number of failed plugins when the generation fails', async () => {
    using _log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const setup = () => {
      throw new Error('setup failed')
    }
    const pluginOptions = getPluginOptions(unpluginFactory({ config: createConfig(setup) }, viteMeta))

    await expect(pluginOptions.buildStart?.call(createBuildContext())).rejects.toThrow('[unplugin-kubb] Generation failed: 1 failed plugin')
  })

  test('looks for the kubb.config.ts from `cwd`, and loads it again after a failed load', async () => {
    const root = await createRoot()
    const pluginOptions = getPluginOptions(unpluginFactory({ cwd: root }, viteMeta))

    await expect(pluginOptions.buildStart?.call(createBuildContext())).rejects.toThrow('[unplugin-kubb] Config is not set')

    await fs.writeFile(path.join(root, 'kubb.config.ts'), "export default { output: { path: './gen' } }\n")

    await expect(pluginOptions.buildStart?.call(createBuildContext())).resolves.toBeUndefined()
  })

  test('generates outside a bundler, and fails when no config is found', async () => {
    const root = await createRoot()
    const setup = vi.fn()

    await generateOnce({ config: createConfig(setup) })

    expect(setup).toHaveBeenCalledTimes(1)
    await expect(generateOnce({ cwd: root })).rejects.toThrow('[unplugin-kubb] Config is not set')
  })

  test('watches the files an imported spec refers to', async () => {
    const root = await createRoot()
    const spec = path.join(root, 'pet.openapi.yaml')
    await fs.mkdir(path.join(root, 'external'))
    await fs.writeFile(path.join(root, 'external', 'pet.yaml'), 'type: object\n')
    await fs.writeFile(
      spec,
      "openapi: 3.0.3\ninfo: { title: Pets, version: 1.0.0 }\npaths: {}\ncomponents:\n  schemas:\n    Pet:\n      $ref: './external/pet.yaml'\n",
    )
    const [, importPlugin] = unpluginFactory({ config: { output: { path: './gen' } } }, viteMeta)
    const load = importPlugin?.load
    if (typeof load !== 'function') throw new Error('Expected a load hook')
    const context = { ...createBuildContext(), error: vi.fn(), warn: vi.fn() }

    await load.call(context, spec)

    expect(context.addWatchFile).toHaveBeenCalledWith(path.join(root, 'external', 'pet.yaml'))
  })
})
