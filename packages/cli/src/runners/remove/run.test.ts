import { readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import * as clack from '@clack/prompts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createProject, registryEntry, registryIndex, stubFetch, stubStdinTTY } from '../../utils/registryFixture.ts'
import { uninstallPackages } from '../init/utils.ts'
import { run } from './run.ts'
import { extensionKinds } from '@internals/shared'

vi.mock('../init/utils.ts', () => ({
  detectPackageManager: vi.fn(async () => ({ name: 'pnpm', agent: 'pnpm' })),
  uninstallPackages: vi.fn(async () => {}),
}))
vi.mock('@clack/prompts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@clack/prompts')>()),
  autocompleteMultiselect: vi.fn(async () => []),
  confirm: vi.fn(async () => true),
}))

const pluginX = registryEntry({ name: 'plugin-x', version: '1.2.0', manifest: { export: 'pluginX' } })
const pluginY = registryEntry({ name: 'plugin-y', version: '1.0.0', manifest: { export: 'pluginY', dependencies: ['plugin-x'] } })
const parserTs = {
  ...registryEntry({ name: 'parser-ts', version: '5.0.0', kind: extensionKinds.parser, manifest: { export: 'parserTs' } }),
  id: 'kubb-labs/parser-ts',
}
const parserTsArtifact = { ...parserTs, artifact: { ...parserTs.artifact, package: '@kubb/parser-ts' } }
const adapterX = registryEntry({ name: 'adapter-x', version: '1.0.0', kind: extensionKinds.adapter, manifest: { export: 'adapterX' } })

const config = (plugins: string, imports = `import { pluginX } from '@acme/kubb-plugin-x'\n`) =>
  `import { defineConfig } from 'kubb/config'\n${imports}\nexport default defineConfig({\n  input: './petStore.yaml',\n  plugins: [${plugins}],\n})\n`
const configWithBoth = config('pluginX(), pluginY()', `import { pluginX } from '@acme/kubb-plugin-x'\nimport { pluginY } from '@acme/kubb-plugin-y'\n`)

let cwd: string
let output: Array<string>

beforeEach(async () => {
  cwd = await createProject({ '@acme/kubb-plugin-x': { version: '1.2.0' } })
  await writeFile(path.join(cwd, 'kubb.config.ts'), config('pluginX()'))
  vi.spyOn(process, 'cwd').mockReturnValue(cwd)
  output = []
  for (const method of ['log', 'warn', 'error'] as const)
    vi.spyOn(console, method).mockImplementation((...args) => void output.push(stripVTControlCharacters(args.join(' '))))
  stubFetch({ body: registryIndex([pluginX, pluginY, parserTsArtifact, adapterX]) })
  process.exitCode = undefined
})

afterEach(async () => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.mocked(uninstallPackages).mockClear()
  vi.mocked(clack.confirm).mockClear()
  vi.mocked(clack.autocompleteMultiselect).mockClear()
  process.exitCode = undefined
  await rm(cwd, { recursive: true, force: true })
})

describe('kubb remove', () => {
  it('stops after the preview with --dry-run: no uninstall, no config write, no question', async () => {
    await run({ ids: ['acme/plugin-x'], yes: false, uninstall: true, dryRun: true })

    const printed = output.join('\n')
    expect(printed).toContain('  - plugins: [pluginX()],')
    expect(printed).toContain('Uninstalls @acme/kubb-plugin-x')
    expect(printed).toContain('Dry run: nothing was uninstalled or written. Run the same command without --dry-run to remove it.')
    expect(uninstallPackages).not.toHaveBeenCalled()
    expect(clack.confirm).not.toHaveBeenCalled()
    expect(await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).toBe(config('pluginX()'))
    expect(process.exitCode).toBeUndefined()
  })

  it('removes the plugin from the config and uninstalls its package', async () => {
    await run({ ids: ['acme/plugin-x'], yes: true, uninstall: true })

    expect(await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).toBe(config('', ''))
    expect(uninstallPackages).toHaveBeenCalledWith({ packages: ['@acme/kubb-plugin-x'], packageManager: expect.objectContaining({ name: 'pnpm' }), cwd })
    expect(output.join('\n')).toContain('Plugin removed')
    expect(process.exitCode).toBeUndefined()
  })

  it('previews the lines it removes and asks before changing anything', async () => {
    vi.mocked(clack.confirm).mockResolvedValueOnce(false)

    await run({ ids: ['acme/plugin-x'], yes: false, uninstall: true })

    const printed = output.join('\n')
    expect(printed).toContain(`- import { pluginX } from '@acme/kubb-plugin-x'`)
    expect(printed).toContain('Uninstalls @acme/kubb-plugin-x')
    expect(printed).toContain('Remove canceled')
    expect(await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).toBe(config('pluginX()'))
    expect(uninstallPackages).not.toHaveBeenCalled()
  })

  it('offers the installed extensions the registry lists, except adapters and the extensions that ship with kubb', async () => {
    using _stdin = stubStdinTTY(true)
    const devDependencies = {
      '@acme/kubb-plugin-y': '^1.0.0',
      '@acme/kubb-plugin-x': '^1.2.0',
      '@acme/kubb-adapter-x': '^1.0.0',
      '@kubb/parser-ts': '^5.0.0',
      'left-pad': '^1.0.0',
    }
    await writeFile(path.join(cwd, 'package.json'), JSON.stringify({ devDependencies }))
    vi.mocked(clack.autocompleteMultiselect).mockResolvedValueOnce(['acme/plugin-x'])

    await run({ ids: [], yes: false, uninstall: true })

    const prompt = vi.mocked(clack.autocompleteMultiselect).mock.calls[0]![0]
    expect(prompt.message).toBe('Pick the extensions to remove')
    expect(prompt.options).toStrictEqual([
      { value: 'acme/plugin-x', label: 'acme/plugin-x (community) · An extension' },
      { value: 'acme/plugin-y', label: 'acme/plugin-y (community) · An extension' },
    ])
    expect(await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).toBe(config('', ''))
  })

  it('says there is nothing to remove, without a prompt', async () => {
    using _stdin = stubStdinTTY(true)
    await writeFile(path.join(cwd, 'package.json'), JSON.stringify({ devDependencies: { '@acme/kubb-adapter-x': '^1.0.0', '@kubb/parser-ts': '^5.0.0' } }))

    await run({ ids: [], yes: false, uninstall: true })

    expect(output.join('\n')).toContain('  Adapters and extensions that ship with kubb are not listed.\n\n✓ No installed extensions to remove')
    expect(clack.autocompleteMultiselect).not.toHaveBeenCalled()
  })

  it('ends with Remove canceled when nothing is picked', async () => {
    using _stdin = stubStdinTTY(true)

    await run({ ids: [], yes: false, uninstall: true })

    expect(output.join('\n')).toContain('No changes made\n\n○ Remove canceled')
    expect(await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).toBe(config('pluginX()'))
  })

  it.each([
    { label: 'with --yes', yes: true },
    { label: 'outside a terminal', yes: false },
  ])('exits with code 2 without ids $label', async ({ yes }) => {
    using _stdin = stubStdinTTY(false)

    await run({ ids: [], yes, uninstall: true })

    expect(output.join('\n')).toContain('Pass registry ids, such as plugin-zod, when using --yes or outside a terminal.')
    expect(process.exitCode).toBe(2)
  })

  it('keeps exit code 1 when one id fails, and still removes the ids after it', async () => {
    await run({ ids: ['acme/plugin-nope', 'acme/plugin-x'], yes: true, uninstall: true })

    expect(output.join('\n')).toContain('✗ No extension named acme/plugin-nope')
    expect(await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).toBe(config('', ''))
    expect(process.exitCode).toBe(1)
  })

  it('removes a plugin before the plugin it needs', async () => {
    await writeFile(path.join(cwd, 'kubb.config.ts'), configWithBoth)

    await run({ ids: ['acme/plugin-x', 'acme/plugin-y'], yes: true, uninstall: true })

    expect(await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).toBe(config('', ''))
    expect(process.exitCode).toBeUndefined()
  })

  it('stops the run when the confirmation is canceled', async () => {
    const pluginW = registryEntry({ name: 'plugin-w', version: '1.0.0', manifest: { export: 'pluginW' } })
    stubFetch({ body: registryIndex([pluginX, pluginW]) })
    const source = config('pluginX(), pluginW()', `import { pluginX } from '@acme/kubb-plugin-x'\nimport { pluginW } from '@acme/kubb-plugin-w'\n`)
    await writeFile(path.join(cwd, 'kubb.config.ts'), source)
    vi.mocked(clack.confirm).mockResolvedValueOnce(clack.CANCEL_SYMBOL)

    await run({ ids: ['acme/plugin-w', 'acme/plugin-x'], yes: false, uninstall: true })

    expect(clack.confirm).toHaveBeenCalledOnce()
    expect(output.join('\n')).not.toContain('plugin-x v1.2.0')
    expect(uninstallPackages).not.toHaveBeenCalled()
    expect(await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).toBe(source)
  })

  it('skips a plugin that a plugin the user kept needs, without a failure', async () => {
    await writeFile(path.join(cwd, 'kubb.config.ts'), configWithBoth)
    vi.mocked(clack.confirm).mockResolvedValueOnce(false)

    await run({ ids: ['acme/plugin-x', 'acme/plugin-y'], yes: false, uninstall: true })

    expect(clack.confirm).toHaveBeenCalledOnce()
    expect(output.join('\n')).toContain('You kept plugin-y, which needs it.')
    expect(uninstallPackages).not.toHaveBeenCalled()
    expect(await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).toBe(configWithBoth)
    expect(process.exitCode).toBeUndefined()
  })

  it('fails each later id on its own when the config cannot be read again', async () => {
    const pluginW = registryEntry({ name: 'plugin-w', version: '1.0.0', manifest: { export: 'pluginW' } })
    const pluginV = registryEntry({ name: 'plugin-v', version: '1.0.0', manifest: { export: 'pluginV' } })
    stubFetch({ body: registryIndex([pluginX, pluginW, pluginV]) })
    vi.mocked(uninstallPackages).mockImplementationOnce(async () => rm(path.join(cwd, 'kubb.config.ts')))

    await run({ ids: ['acme/plugin-x', 'acme/plugin-w', 'acme/plugin-v'], yes: true, uninstall: true })

    expect(output.join('\n')).toContain('✓ Plugin removed')
    expect(output.filter((line) => line.includes('✗ Remove failed'))).toHaveLength(2)
    expect(process.exitCode).toBe(1)
  })

  it('keeps the package with --no-uninstall', async () => {
    await run({ ids: ['acme/plugin-x'], yes: true, uninstall: false })

    expect(await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).toBe(config('', ''))
    expect(uninstallPackages).not.toHaveBeenCalled()
  })

  it('refuses a plugin another plugin in the config needs', async () => {
    await writeFile(
      path.join(cwd, 'kubb.config.ts'),
      config('pluginX(), pluginY()', `import { pluginX } from '@acme/kubb-plugin-x'\nimport { pluginY } from '@acme/kubb-plugin-y'\n`),
    )

    await run({ ids: ['acme/plugin-x'], yes: true, uninstall: true })

    expect(output.join('\n')).toContain('plugin-y needs plugin-x')
    expect(uninstallPackages).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(1)
  })

  it('removes a plugin that only a switched-off plugin needs', async () => {
    await writeFile(
      path.join(cwd, 'kubb.config.ts'),
      [
        `import { defineConfig } from 'kubb/config'`,
        `import { pluginX } from '@acme/kubb-plugin-x'`,
        `import { pluginY } from '@acme/kubb-plugin-y'`,
        '',
        'export default defineConfig({',
        `  input: './petStore.yaml',`,
        '  plugins: [',
        '    pluginX(),',
        '    // kubb:disabled @acme/kubb-plugin-y 1',
        '    // pluginY(),',
        '  ],',
        '})',
        '',
      ].join('\n'),
    )

    await run({ ids: ['acme/plugin-x'], yes: true, uninstall: true })

    expect(output.join('\n')).not.toContain('plugin-y needs plugin-x')
    expect(await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).not.toContain('pluginX')
  })

  it('keeps the package when another config entry still imports it', async () => {
    await writeFile(
      path.join(cwd, 'kubb.config.ts'),
      `import { defineConfig } from 'kubb/config'\nimport { pluginX } from '@acme/kubb-plugin-x'\n\nexport default defineConfig([\n  { plugins: [pluginX()] },\n  { plugins: [pluginX()] },\n])\n`,
    )

    await run({ ids: ['acme/plugin-x'], yes: true, uninstall: true })

    expect(await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).toContain('{ plugins: [] },\n  { plugins: [pluginX()] },')
    expect(output.join('\n')).toContain('which another config entry still imports')
    expect(uninstallPackages).not.toHaveBeenCalled()
  })

  it('exits with code 2 when the id is not owner/slug', async () => {
    await run({ ids: ['acme/plugin/x'], yes: true, uninstall: true })

    expect(output.join('\n')).toContain('"acme/plugin/x" is not a registry id')
    expect(process.exitCode).toBe(2)
  })

  it('refuses the adapter', async () => {
    await run({ ids: ['acme/adapter-x'], yes: true, uninstall: true })

    expect(output.join('\n')).toContain('The adapter cannot be removed')
    expect(process.exitCode).toBe(1)
  })

  it('removes a parser that ships with kubb from the config and keeps it installed', async () => {
    await writeFile(
      path.join(cwd, 'kubb.config.ts'),
      `import { parserMd } from '@kubb/parser-md'\nimport { parserTs } from '@kubb/parser-ts'\n\nexport default defineConfig({\n  parsers: [parserTs(), parserMd()],\n})\n`,
    )

    await run({ ids: ['kubb-labs/parser-ts'], yes: true, uninstall: true })

    expect(await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).toBe(
      `import { parserMd } from '@kubb/parser-md'\n\nexport default defineConfig({\n  parsers: [parserMd()],\n})\n`,
    )
    expect(uninstallPackages).not.toHaveBeenCalled()
  })

  it('exits with code 1 when the config cannot be edited', async () => {
    await writeFile(
      path.join(cwd, 'kubb.config.ts'),
      `import { parserTs } from '@kubb/parser-ts'\n\nexport default defineConfig({\n  parsers: [parserTs()],\n})\n`,
    )

    await run({ ids: ['kubb-labs/parser-ts'], yes: true, uninstall: true })

    expect(output.join('\n')).toContain('@kubb/parser-ts is the last parser in the parsers array')
    expect(process.exitCode).toBe(1)
  })
})
