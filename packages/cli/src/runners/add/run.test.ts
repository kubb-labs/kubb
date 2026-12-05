import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { Harness } from '@kubb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as clack from '@clack/prompts'
import { registryEntry, registryIndex, stubFetch, stubStdinTTY } from '../../utils/registryFixture.ts'
import { installPackages } from '../init/utils.ts'
import { run } from './run.ts'
import { extensionKinds } from '@internals/shared'

vi.mock('../init/utils.ts', () => ({
  detectPackageManager: vi.fn(async () => ({ name: 'pnpm', agent: 'pnpm' })),
  installPackages: vi.fn(async () => {}),
}))
vi.mock('@clack/prompts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@clack/prompts')>()),
  autocompleteMultiselect: vi.fn(async () => ['acme/plugin-x']),
  confirm: vi.fn(async () => true),
  select: vi.fn(async () => true),
}))

const configSource = `import { defineConfig } from 'kubb/config'\n\nexport default defineConfig({\n  input: './petStore.yaml',\n  plugins: [],\n})\n`

const pluginX = registryEntry({ name: 'plugin-x', version: '1.2.0', manifest: { export: 'pluginX' } })

let cwd: string
let output: Array<string>

beforeEach(async () => {
  cwd = await mkdtemp(path.join(tmpdir(), 'kubb-add-'))
  await writeFile(path.join(cwd, 'kubb.config.ts'), configSource)
  vi.spyOn(process, 'cwd').mockReturnValue(cwd)
  output = []
  for (const method of ['log', 'warn', 'error'] as const)
    vi.spyOn(console, method).mockImplementation((...args) => void output.push(stripVTControlCharacters(args.join(' '))))
  process.exitCode = undefined
})

afterEach(async () => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.mocked(installPackages).mockClear()
  vi.mocked(clack.select).mockClear()
  vi.mocked(clack.confirm).mockClear()
  vi.mocked(clack.autocompleteMultiselect).mockClear()
  process.exitCode = undefined
  await rm(cwd, { recursive: true, force: true })
})

const pluginTs = { ...registryEntry({ name: 'plugin-ts', version: '5.0.0', manifest: { export: 'pluginTs' } }), id: 'kubb-labs/plugin-ts' }
const pluginZod = {
  ...registryEntry({
    name: 'plugin-zod',
    version: '5.2.0',
    manifest: { export: 'pluginZod', description: 'Zod schemas from your spec', dependencies: ['plugin-ts'] },
  }),
  id: 'kubb-labs/plugin-zod',
}

function withRuntime<TEntry extends { manifest: object }>({
  entry,
  runtimeDependencies,
}: {
  entry: TEntry
  runtimeDependencies: Record<string, string>
}): TEntry {
  return { ...entry, manifest: { ...entry.manifest, runtimeDependencies } }
}

describe('kubb add', () => {
  it('installs the pinned version and adds the plugin to the config, reading the index once', async () => {
    stubFetch({ body: registryIndex([pluginX]) })

    await run({ ids: ['acme/plugin-x'], yes: true, install: true })

    expect(vi.mocked(Harness.prototype.fetch).mock.calls.map(([url]) => url)).toStrictEqual(['https://kubb.dev/registry/index.json'])
    // A manifest without runtimeDependencies, like most community plugins, gets one install.
    expect(installPackages).toHaveBeenCalledOnce()
    expect(installPackages).toHaveBeenCalledWith({
      packages: ['@acme/kubb-plugin-x@1.2.0'],
      packageManager: expect.objectContaining({ name: 'pnpm' }),
      cwd,
      onLine: expect.any(Function),
      mode: 'dev',
    })
    const config = await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')
    expect(config).toContain(`import { pluginX } from '@acme/kubb-plugin-x'`)
    expect(config).toContain('plugins: [pluginX()]')
    expect(output.join('\n')).toContain('✓ Plugin ready')
    expect(output.join('\n')).toContain('Packages  1 installed with pnpm')
    expect(output.join('\n')).toContain('Next     kubb generate')
    // The details come before the verdict.
    const summary = output.join('\n').split('✓ Plugin ready')[0]!
    expect(summary).toContain('+ pluginX()')
    expect(summary).not.toContain('export default')
    expect(output.join('\n')).toContain('Options  kubb.dev/extensions/acme/plugin-x')
    expect(process.exitCode).toBeUndefined()
  })

  it('previews the packages and the exact config lines before asking', async () => {
    stubFetch({ body: registryIndex([pluginX]) })

    await run({ ids: ['acme/plugin-x'], yes: false, install: true })

    const printed = output.join('\n')
    expect(printed).toContain('plugin-x v1.2.0 · An extension')
    expect(printed).toContain('Installs  @acme/kubb-plugin-x@1.2.0')
    expect(printed).toContain('Config    kubb.config.ts')
    expect(printed).toContain(`  + import { pluginX } from '@acme/kubb-plugin-x'`)
    expect(printed).toContain('  + plugins: [pluginX()],')
    expect(clack.confirm).toHaveBeenCalledWith(expect.objectContaining({ message: 'Add it?' }))
  })

  it('stops after the preview with --dry-run: no install, no config write, no question', async () => {
    stubFetch({ body: registryIndex([pluginX]) })

    await run({ ids: ['acme/plugin-x'], yes: false, install: true, dryRun: true })

    const printed = output.join('\n')
    expect(printed).toContain('Installs  @acme/kubb-plugin-x@1.2.0')
    expect(printed).toContain('  + plugins: [pluginX()],')
    expect(printed).toContain('Dry run: nothing was installed or written. Run the same command without --dry-run to add it.')
    expect(installPackages).not.toHaveBeenCalled()
    expect(clack.confirm).not.toHaveBeenCalled()
    expect(await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).toBe(configSource)
    expect(process.exitCode).toBeUndefined()

    stubFetch({ body: registryIndex([pluginTs, pluginZod]) })
    await run({ ids: ['plugin-zod'], yes: false, install: true, dryRun: true })

    expect(clack.select).not.toHaveBeenCalled()
    expect(output.join('\n')).toContain('Installs  @acme/kubb-plugin-ts@5.0.0  @acme/kubb-plugin-zod@5.2.0')
    expect(installPackages).not.toHaveBeenCalled()
  })

  it('fails a dry run when the config passed with --config cannot be read', async () => {
    stubFetch({ body: registryIndex([pluginX]) })

    await run({ ids: ['acme/plugin-x'], configPath: './missing.ts', yes: false, install: true, dryRun: true })

    expect(output.join('\n')).toContain('Could not read missing.ts. Check the path passed with --config.')
    expect(installPackages).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(1)
  })

  it('offers the extensions the project has not installed, sorted by short id', async () => {
    using _stdin = stubStdinTTY(true)
    const adapterX = registryEntry({ name: 'adapter-x', version: '2.0.0', kind: extensionKinds.adapter })
    // Sorted by full id, kubb-labs/plugin-zod would come before lorem/plugin-w.
    const pluginW = { ...registryEntry({ name: 'plugin-w', version: '1.0.0' }), id: 'lorem/plugin-w' }
    // Ships with `kubb`, so it counts as installed.
    const pluginBarrel = {
      ...registryEntry({ name: 'plugin-barrel', version: '5.2.0', artifact: { package: '@kubb/plugin-barrel' } }),
      id: 'kubb-labs/plugin-barrel',
    }
    stubFetch({ body: registryIndex([pluginZod, pluginW, adapterX, pluginX, pluginBarrel]) })
    await writeFile(path.join(cwd, 'package.json'), JSON.stringify({ devDependencies: { '@acme/kubb-adapter-x': '^2.0.0' } }))

    await run({ ids: [], yes: false, install: false })

    const prompt = vi.mocked(clack.autocompleteMultiselect).mock.calls[0]![0]
    expect(prompt.message).toBe('Pick the extensions to add · 3 not installed')
    expect(prompt.options).toStrictEqual([
      { value: 'acme/plugin-x', label: 'acme/plugin-x (community) · An extension' },
      { value: 'lorem/plugin-w', label: 'lorem/plugin-w (community) · An extension' },
      { value: 'kubb-labs/plugin-zod', label: 'plugin-zod · Zod schemas from your spec' },
    ])
  })

  it('searches the picker on the id, display name, and description', async () => {
    using _stdin = stubStdinTTY(true)
    stubFetch({
      body: registryIndex([registryEntry({ name: 'adapter-x', version: '2.0.0', manifest: { displayName: 'Adapter X', description: 'Reads X files.' } })]),
    })

    await run({ ids: [], yes: false, install: false })

    const prompt = vi.mocked(clack.autocompleteMultiselect).mock.calls[0]![0]
    const option = { value: 'acme/adapter-x', label: '' }
    expect(['adapter-x', 'adapter x', 'x files', 'plugin-x'].map((search) => prompt.filter!(search, option))).toStrictEqual([true, true, true, false])
    expect(Harness.prototype.fetch).toHaveBeenCalledTimes(1)
  })

  it('adds each picked extension in turn', async () => {
    using _stdin = stubStdinTTY(true)
    const pluginY = registryEntry({ name: 'plugin-y', version: '1.0.0', manifest: { export: 'pluginY' } })
    stubFetch({ body: registryIndex([pluginX, pluginY]) })
    vi.mocked(clack.autocompleteMultiselect).mockResolvedValueOnce(['acme/plugin-x', 'acme/plugin-y'])

    await run({ ids: [], yes: false, install: false })

    expect(clack.confirm).toHaveBeenCalledTimes(2)
    expect(await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).toContain('plugins: [pluginX(), pluginY()]')
  })

  it('ends with Add canceled when nothing is picked', async () => {
    using _stdin = stubStdinTTY(true)
    stubFetch({ body: registryIndex([pluginX]) })
    vi.mocked(clack.autocompleteMultiselect).mockResolvedValueOnce([])

    await run({ ids: [], yes: false, install: true })

    expect(output.join('\n')).toContain('No changes made\n\n○ Add canceled')
    expect(installPackages).not.toHaveBeenCalled()
    expect(process.exitCode).toBeUndefined()
  })

  it('says there is nothing to add, without a prompt, when every extension is installed', async () => {
    using _stdin = stubStdinTTY(true)
    stubFetch({ body: registryIndex([pluginX]) })
    await writeFile(path.join(cwd, 'package.json'), JSON.stringify({ devDependencies: { '@acme/kubb-plugin-x': '^1.2.0' } }))

    await run({ ids: [], yes: false, install: true })

    expect(output.join('\n')).toContain('✓ No extensions to add')
    expect(clack.autocompleteMultiselect).not.toHaveBeenCalled()
  })

  it('adds each named id in turn, after reading the config the id before changed', async () => {
    stubFetch({ body: registryIndex([pluginTs, pluginZod]) })

    await run({ ids: ['plugin-ts', 'plugin-zod'], yes: true, install: true })

    // plugin-zod sees the pluginTs() call plugin-ts just wrote, so it does not install plugin-ts again.
    expect(vi.mocked(installPackages).mock.calls.map(([options]) => options.packages)).toStrictEqual([
      ['@acme/kubb-plugin-ts@5.0.0'],
      ['@acme/kubb-plugin-zod@5.2.0'],
    ])
    expect(await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).toContain('plugins: [pluginTs(), pluginZod()]')
    expect(Harness.prototype.fetch).toHaveBeenCalledTimes(1)
  })

  it('keeps exit code 1 when one id fails, and still adds the ids after it', async () => {
    stubFetch({ body: registryIndex([pluginX]) })

    await run({ ids: ['plugin-nope', 'acme/plugin-x'], yes: true, install: true })

    const printed = output.join('\n')
    expect(printed).toContain('✗ No extension named plugin-nope')
    expect(printed).toContain('✓ Plugin ready')
    expect(process.exitCode).toBe(1)
  })

  it('shows the intro once and heads each later id with its short id', async () => {
    stubFetch({ body: registryIndex([pluginTs, pluginX]) })

    await run({ ids: ['acme/plugin-x', 'plugin-ts'], yes: true, install: true })

    expect(output.filter((line) => line.includes('Kubb Add'))).toHaveLength(1)
    expect(output.slice(output.findIndex((line) => line.includes('✓ Plugin ready')))).toContain('plugin-ts')
  })

  it('adds a plugin before the plugins that need it', async () => {
    stubFetch({ body: registryIndex([pluginTs, pluginZod]) })

    await run({ ids: ['plugin-zod', 'plugin-ts'], yes: false, install: true })

    expect(clack.select).not.toHaveBeenCalled()
    expect(vi.mocked(installPackages).mock.calls.map(([options]) => options.packages)).toStrictEqual([
      ['@acme/kubb-plugin-ts@5.0.0'],
      ['@acme/kubb-plugin-zod@5.2.0'],
    ])
  })

  it('does not ask again about a plugin declined earlier in the run', async () => {
    stubFetch({ body: registryIndex([pluginTs, pluginZod]) })
    vi.mocked(clack.confirm).mockResolvedValueOnce(false)

    await run({ ids: ['plugin-zod', 'plugin-ts'], yes: false, install: true })

    expect(clack.select).not.toHaveBeenCalled()
    expect(vi.mocked(installPackages).mock.calls.map(([options]) => options.packages)).toStrictEqual([['@acme/kubb-plugin-zod@5.2.0']])
    expect(output.join('\n')).toContain('Missing plugins  plugin-ts')
  })

  it('stops the run when a question is canceled', async () => {
    stubFetch({ body: registryIndex([pluginTs, pluginX]) })
    vi.mocked(clack.confirm).mockResolvedValueOnce(clack.CANCEL_SYMBOL)

    await run({ ids: ['acme/plugin-x', 'plugin-ts'], yes: false, install: true })

    expect(clack.confirm).toHaveBeenCalledOnce()
    expect(output.join('\n')).not.toContain('plugin-ts v5.0.0')
    expect(installPackages).not.toHaveBeenCalled()
  })

  it('previews each id in a dry run from the config the id before planned', async () => {
    stubFetch({ body: registryIndex([pluginTs, pluginZod]) })

    await run({ ids: ['plugin-ts', 'plugin-zod'], yes: false, install: true, dryRun: true })

    const printed = output.join('\n')
    expect(printed.match(/\+ import \{ pluginTs \}/g)).toHaveLength(1)
    expect(printed).toContain('Installs  @acme/kubb-plugin-zod@5.2.0\n')
    expect(await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).toBe(configSource)
  })

  it.each([
    {
      label: 'adds both with --yes',
      yes: true,
      answer: true,
      installs: ['@acme/kubb-plugin-ts@5.0.0', '@acme/kubb-plugin-zod@5.2.0'],
      plugins: 'plugins: [pluginTs(), pluginZod()]',
    },
    { label: 'adds only the extension when told to', yes: false, answer: false, installs: ['@acme/kubb-plugin-zod@5.2.0'], plugins: 'plugins: [pluginZod()]' },
  ])('$label when a required plugin is missing from the config', async ({ yes, answer, installs, plugins }) => {
    stubFetch({ body: registryIndex([pluginTs, pluginZod]) })
    if (!yes) vi.mocked(clack.select).mockResolvedValueOnce(answer)

    await run({ ids: ['plugin-zod'], yes, install: true })

    expect(vi.mocked(clack.select).mock.calls.length).toBe(yes ? 0 : 1)
    expect(installPackages).toHaveBeenCalledWith({ packages: installs, packageManager: expect.anything(), cwd, onLine: expect.any(Function), mode: 'dev' })
    expect(await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).toContain(plugins)
    if (!answer) expect(output.join('\n')).toContain('Plugin configured; dependencies missing')
  })

  it('installs the runtime dependencies as dependencies, after the plugins', async () => {
    stubFetch({ body: registryIndex([pluginTs, withRuntime({ entry: pluginZod, runtimeDependencies: { zod: '^4.0.0' } })]) })

    await run({ ids: ['plugin-zod'], yes: true, install: true })

    expect(vi.mocked(installPackages).mock.calls.map(([options]) => [options.packages, options.mode])).toStrictEqual([
      [['@acme/kubb-plugin-ts@5.0.0', '@acme/kubb-plugin-zod@5.2.0'], 'dev'],
      [['zod@^4.0.0'], 'prod'],
    ])
    expect(output.join('\n')).toContain('Packages  3 installed with pnpm')
  })

  it('skips a runtime dependency the project lists in dependencies or devDependencies', async () => {
    const runtimeDependencies = { zod: '^4.0.0', '@standard-schema/spec': '^1.0.0', valibot: '^1.0.0' }
    await writeFile(
      path.join(cwd, 'package.json'),
      JSON.stringify({ dependencies: { '@standard-schema/spec': '^1.0.0' }, devDependencies: { valibot: '^1.0.0' } }),
    )
    stubFetch({ body: registryIndex([withRuntime({ entry: pluginX, runtimeDependencies })]) })

    await run({ ids: ['acme/plugin-x'], yes: true, install: true })

    expect(vi.mocked(installPackages).mock.calls.at(-1)?.[0]).toMatchObject({ packages: ['zod@^4.0.0'], mode: 'prod' })
  })

  it('shows the runtime dependencies on a Runtime line in a dry run, and installs nothing', async () => {
    stubFetch({ body: registryIndex([withRuntime({ entry: pluginX, runtimeDependencies: { zod: '^4.0.0' } })]) })

    await run({ ids: ['acme/plugin-x'], yes: true, install: true, dryRun: true })

    expect(output.join('\n')).toContain('Runtime   zod@^4.0.0')
    expect(installPackages).not.toHaveBeenCalled()
  })

  it('tells what to install by hand with --no-install, runtime dependencies included', async () => {
    stubFetch({ body: registryIndex([withRuntime({ entry: pluginX, runtimeDependencies: { zod: '^4.0.0' } })]) })

    await run({ ids: ['acme/plugin-x'], yes: true, install: false })

    const printed = output.join('\n')
    expect(installPackages).not.toHaveBeenCalled()
    expect(printed).not.toContain('Runtime   ')
    expect(printed).toContain('Install @acme/kubb-plugin-x@1.2.0 to use it.')
    expect(printed).toContain("Add zod@^4.0.0 to your app's dependencies.")
  })

  it.each([
    { first: '^4.0.0', second: '^4.2.0' },
    { first: '^4.2.0', second: '^4.0.0' },
  ])('installs the narrower range when plugins list $first and $second for one runtime dependency', async ({ first, second }) => {
    stubFetch({
      body: registryIndex([
        withRuntime({ entry: pluginTs, runtimeDependencies: { zod: first } }),
        withRuntime({ entry: pluginZod, runtimeDependencies: { zod: second } }),
      ]),
    })

    await run({ ids: ['plugin-zod'], yes: true, install: true })

    expect(vi.mocked(installPackages).mock.calls.at(-1)?.[0]).toMatchObject({ packages: ['zod@^4.2.0'], mode: 'prod' })
  })

  it.each([
    { first: '>=4.1.5', second: '~4.1.0', installed: '>=4.1.5 ~4.1.0' },
    { first: '4.0.0 - 4.5.0', second: '>=4.2.0', installed: '>=4.0.0 <=4.5.0 >=4.2.0' },
  ])('installs the versions both $first and $second allow when they only partly overlap', async ({ first, second, installed }) => {
    stubFetch({
      body: registryIndex([
        withRuntime({ entry: pluginTs, runtimeDependencies: { zod: first } }),
        withRuntime({ entry: pluginZod, runtimeDependencies: { zod: second } }),
      ]),
    })

    await run({ ids: ['plugin-zod'], yes: true, install: true })

    expect(vi.mocked(installPackages).mock.calls.at(-1)?.[0]).toMatchObject({ packages: [`zod@${installed}`], mode: 'prod' })
  })

  it("installs the requested plugin's range and warns when two ranges do not overlap", async () => {
    stubFetch({
      body: registryIndex([
        withRuntime({ entry: pluginTs, runtimeDependencies: { zod: '^3.0.0' } }),
        withRuntime({ entry: pluginZod, runtimeDependencies: { zod: '^4.0.0' } }),
      ]),
    })

    await run({ ids: ['plugin-zod'], yes: true, install: true })

    expect(vi.mocked(installPackages).mock.calls.at(-1)?.[0]).toMatchObject({ packages: ['zod@^4.0.0'], mode: 'prod' })
    expect(output.join('\n')).toContain('zod@^3.0.0 and zod@^4.0.0 do not overlap. Installing zod@^4.0.0 for plugin-zod.')
  })

  it('keeps an installed version outside the range, and warns', async () => {
    await writeFile(path.join(cwd, 'package.json'), JSON.stringify({ dependencies: { zod: '^3.23.8' } }))
    await mkdir(path.join(cwd, 'node_modules', 'zod'), { recursive: true })
    await writeFile(path.join(cwd, 'node_modules', 'zod', 'package.json'), JSON.stringify({ name: 'zod', version: '3.23.8' }))
    stubFetch({ body: registryIndex([withRuntime({ entry: pluginX, runtimeDependencies: { zod: '^4.0.0' } })]) })

    await run({ ids: ['acme/plugin-x'], yes: true, install: true })

    expect(installPackages).toHaveBeenCalledOnce()
    expect(output.join('\n')).toContain('plugin-x needs zod@^4.0.0, and 3.23.8 is installed.')
  })

  it('configures the plugin and warns when the runtime dependencies fail to install', async () => {
    stubFetch({ body: registryIndex([withRuntime({ entry: pluginX, runtimeDependencies: { zod: '^4.0.0' } })]) })
    vi.mocked(installPackages).mockResolvedValueOnce().mockRejectedValueOnce(new Error('ERESOLVE could not resolve'))

    await run({ ids: ['acme/plugin-x'], yes: true, install: true })

    const printed = output.join('\n')
    expect(await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).toContain(`import { pluginX } from '@acme/kubb-plugin-x'`)
    expect(printed).toContain('Could not install zod@^4.0.0: ERESOLVE could not resolve')
    expect(printed).toContain('Plugin configured; runtime libraries missing')
    expect(printed).toContain("Add zod@^4.0.0 to your app's dependencies.")
    expect(process.exitCode).toBe(1)
  })

  it.each([
    { label: 'no id with --yes', ids: [], yes: true },
    { label: 'no id outside a terminal', ids: [], yes: false },
    { label: 'an id that is not owner/slug', ids: ['acme/plugin/x'], yes: true },
  ])('exits with code 2 for $label', async ({ ids, yes }) => {
    using _stdin = stubStdinTTY(false)
    stubFetch({ body: registryIndex([pluginX]) })

    await run({ ids, yes, install: true })

    expect(installPackages).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(2)
  })

  it('suggests the closest id for a typo and links the registry', async () => {
    stubFetch({ body: registryIndex([pluginTs, pluginZod, pluginX]) })

    await run({ ids: ['zod-plugin'], yes: true, install: true })

    const printed = output.join('\n')
    expect(printed).toContain('✗ No extension named zod-plugin')
    expect(printed).toContain('  kubb add plugin-zod')
    expect(printed).toContain('Browse all  kubb.dev/extensions')
    expect(installPackages).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(1)
  })

  it('installs a GitHub release from its commit and imports it by package name', async () => {
    const commit = '0123456789abcdef0123456789abcdef01234567'
    stubFetch({
      body: registryIndex([{ ...pluginX, artifact: { ...pluginX.artifact, kind: 'github', owner: 'acme', repo: 'kubb-plugin-x', tag: 'v1.2.0', commit } }]),
    })

    await run({ ids: ['acme/plugin-x'], yes: true, install: true })

    expect(installPackages).toHaveBeenCalledWith({
      packages: [`github:acme/kubb-plugin-x#${commit}`],
      packageManager: expect.objectContaining({ name: 'pnpm' }),
      cwd,
      onLine: expect.any(Function),
      mode: 'dev',
    })
    expect(await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).toContain(`import { pluginX } from '@acme/kubb-plugin-x'`)
    expect(process.exitCode).toBeUndefined()
  })

  it('exits with code 1 when a plugin was installed but could not be written into the config', async () => {
    await writeFile(path.join(cwd, 'kubb.config.ts'), configSource.replace('plugins: []', 'plugins: getPlugins()'))
    stubFetch({ body: registryIndex([pluginX]) })

    await run({ ids: ['acme/plugin-x'], yes: true, install: true })

    expect(output.join('\n')).toContain('! Plugin needs configuration')
    expect(process.exitCode).toBe(1)
  })

  it('prints the snippet for an adapter instead of editing the config', async () => {
    stubFetch({ body: registryIndex([registryEntry({ name: 'adapter-x', version: '1.2.0', kind: extensionKinds.adapter, manifest: { export: 'adapterX' } })]) })

    await run({ ids: ['acme/adapter-x'], yes: true, install: false })

    const printed = output.join('\n')
    expect(installPackages).not.toHaveBeenCalled()
    expect(await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).toBe(configSource)
    expect(printed).toContain(`import { adapterX } from '@acme/kubb-adapter-x'\n\nadapter: adapterX(),`)
    expect(printed).not.toContain('export default defineConfig(')
    expect(printed).toContain('! Adapter needs configuration')
    expect(printed).toContain('Install @acme/kubb-adapter-x@1.2.0 to use it.')
    expect(printed).toContain('Add the snippet above, then run kubb generate.')
  })

  it('names the runtime libraries that failed for an adapter next to its manual configuration', async () => {
    const adapterX = registryEntry({ name: 'adapter-x', version: '1.2.0', kind: extensionKinds.adapter, manifest: { export: 'adapterX' } })
    stubFetch({ body: registryIndex([withRuntime({ entry: adapterX, runtimeDependencies: { zod: '^4.0.0' } })]) })
    vi.mocked(installPackages).mockResolvedValueOnce().mockRejectedValueOnce(new Error('ERESOLVE could not resolve'))

    await run({ ids: ['acme/adapter-x'], yes: true, install: true })

    const printed = output.join('\n')
    expect(printed).toContain(`import { adapterX } from '@acme/kubb-adapter-x'\n\nadapter: adapterX(),`)
    expect(printed).toContain('! Adapter needs configuration; runtime libraries missing')
    expect(process.exitCode).toBe(1)
  })

  it('refuses a parser before installing it when there is no config', async () => {
    await rm(path.join(cwd, 'kubb.config.ts'))
    stubFetch({
      body: registryIndex([registryEntry({ name: 'parser-yaml', version: '1.2.0', kind: extensionKinds.parser, manifest: { export: 'parserYaml' } })]),
    })

    await run({ ids: ['acme/parser-yaml'], yes: true, install: true })

    expect(installPackages).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(1)
  })

  it('writes a parser into the config with the default parsers, and installs those at the project kubb version', async () => {
    await mkdir(path.join(cwd, 'node_modules', 'kubb'), { recursive: true })
    await writeFile(path.join(cwd, 'node_modules', 'kubb', 'package.json'), JSON.stringify({ name: 'kubb', version: '5.13.0' }))
    await writeFile(path.join(cwd, 'package.json'), JSON.stringify({ devDependencies: { kubb: '^5.13.0' } }))
    stubFetch({
      body: registryIndex([registryEntry({ name: 'parser-yaml', version: '1.2.0', kind: extensionKinds.parser, manifest: { export: 'parserYaml' } })]),
    })

    await run({ ids: ['acme/parser-yaml'], yes: true, install: true })

    expect(installPackages).toHaveBeenCalledWith({
      packages: ['@acme/kubb-parser-yaml@1.2.0', '@kubb/parser-ts@5.13.0', '@kubb/parser-md@5.13.0'],
      packageManager: expect.objectContaining({ name: 'pnpm' }),
      cwd,
      onLine: expect.any(Function),
      mode: 'dev',
    })
    const config = await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')
    expect(config).toContain(`import { parserTs, parserTsx } from '@kubb/parser-ts'`)
    expect(config).toContain('parsers: [parserTs(), parserTsx(), parserMd(), parserYaml()],')
    expect(process.exitCode).toBeUndefined()
  })

  it('appends a parser to the parsers the config lists, without installing the defaults', async () => {
    await writeFile(
      path.join(cwd, 'kubb.config.ts'),
      `import { parserTs } from '@kubb/parser-ts'\n${configSource.replace('plugins: []', 'parsers: [parserTs()],\n  plugins: []')}`,
    )
    stubFetch({
      body: registryIndex([registryEntry({ name: 'parser-yaml', version: '1.2.0', kind: extensionKinds.parser, manifest: { export: 'parserYaml' } })]),
    })

    await run({ ids: ['acme/parser-yaml'], yes: true, install: true })

    expect(installPackages).toHaveBeenCalledWith({
      packages: ['@acme/kubb-parser-yaml@1.2.0'],
      packageManager: expect.objectContaining({ name: 'pnpm' }),
      cwd,
      onLine: expect.any(Function),
      mode: 'dev',
    })
    expect(await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).toContain('parsers: [parserTs(), parserYaml()],')
  })

  it('refuses an extension that needs another Kubb version', async () => {
    stubFetch({ body: registryIndex([{ ...pluginX, manifest: { ...pluginX.manifest, compatibility: { kubb: '>=99.0.0' } } }]) })

    await run({ ids: ['acme/plugin-x'], yes: true, install: true })

    expect(installPackages).not.toHaveBeenCalled()
    expect(output.join('\n')).toMatch(/"plugin-x" requires Kubb >=99\.0\.0/)
    expect(process.exitCode).toBe(1)
  })

  it.each([
    ['an id with another shape', ['../etc/passwd'], 'is not a registry id'],
    ['a package name that is not one', ['acme/plugin-x'], 'No extension named acme/plugin-x'],
    ['no id with --yes', [], 'Pass registry ids, such as plugin-zod, when using --yes or outside a terminal.'],
  ])('refuses %s before installing', async (_label, ids, message) => {
    stubFetch({ body: registryIndex([{ ...pluginX, artifact: { kind: 'npm', package: '--registry=https://evil.test', version: '1.2.0' } }]) })

    await run({ ids, yes: true, install: true })

    expect(installPackages).not.toHaveBeenCalled()
    expect(output.join('\n')).toContain(message)
  })
})
