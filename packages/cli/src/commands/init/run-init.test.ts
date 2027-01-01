import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { DryRunExtension } from '@gunshi/plugin-dryrun'
import * as clack from '@clack/prompts'
import { Diagnostics } from '@kubb/core'
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest'
import { registryEntry, registryIndex, stubFetch } from '../../registry/testing.ts'
import { PackageManager } from '../../package-manager/package-manager.ts'
import { releaseOutput } from '@kubb/core/internal/terminal'
import { run } from './run-init.ts'

vi.mock('@clack/prompts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@clack/prompts')>()),
  select: vi.fn(),
  multiselect: vi.fn(),
  text: vi.fn(),
  confirm: vi.fn(async () => true),
}))

const official = (name: string, manifest: object) => ({
  ...registryEntry({ name, version: '1.0.0', manifest }),
  id: `kubb-labs/${name}`,
})
const index = registryIndex([
  official('plugin-ts', { export: 'pluginTs' }),
  official('plugin-zod', { export: 'pluginZod', runtimeDependencies: { zod: '^4.0.0' } }),
])

// Stand-ins for the `@gunshi/plugin-dryrun` extension: one runs each task, the other returns its dry-run fallback
const wrap = ((fn: unknown) => fn) as DryRunExtension['wrap']
const off: DryRunExtension = { enabled: false, run: ((task: () => unknown) => task()) as DryRunExtension['run'], wrap }
const on: DryRunExtension = {
  enabled: true,
  run: ((_task: unknown, options?: { resolve?: () => unknown }) => options?.resolve?.()) as DryRunExtension['run'],
  wrap,
}

let cwd: string
let install: MockInstance<PackageManager['install']>
let output: Array<string>

beforeEach(async () => {
  install = vi.spyOn(PackageManager.prototype, 'install').mockResolvedValue()
  cwd = await mkdtemp(path.join(tmpdir(), 'kubb-init-run-'))
  await writeFile(path.join(cwd, 'package.json'), JSON.stringify({ name: 'app' }))
  await writeFile(path.join(cwd, 'openapi.yaml'), 'openapi: 3.1.0\npaths: {}\n')
  vi.spyOn(process, 'cwd').mockReturnValue(cwd)
  output = []
  for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation((...args) => void output.push(args.join(' ')))
  process.exitCode = undefined
  stubFetch({ body: index })
})

afterEach(async () => {
  releaseOutput()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.mocked(clack.confirm).mockClear()
  process.exitCode = undefined
  await rm(cwd, { recursive: true, force: true })
})

describe('kubb init', () => {
  it('overwrites an existing config after confirmation', async () => {
    await writeFile(path.join(cwd, 'kubb.config.ts'), '// Old config\nexport default {}\n')

    await run({ yes: false, input: './openapi.yaml', output: './gen', plugins: 'ts', dryRun: off })

    expect(await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).toContain('plugins: [pluginTs()]')
    expect(install).toHaveBeenCalledOnce()
    expect(clack.confirm).toHaveBeenCalledWith(expect.objectContaining({ initialValue: false }))
  })

  it('asks nothing with --yes and flags, and keeps the setup when the first run fails', async () => {
    await run({ yes: true, input: './openapi.yaml', plugins: 'ts,zod', output: 'src/api', dryRun: off })

    expect(install).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ packages: [expect.stringMatching(/^kubb@/), '@acme/kubb-plugin-ts@1.0.0', '@acme/kubb-plugin-zod@1.0.0'], mode: 'dev' }),
    )
    expect(install).toHaveBeenNthCalledWith(2, expect.objectContaining({ packages: ['zod@^4.0.0'], mode: 'prod' }))
    const config = await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')
    expect(config).toContain(`path: 'src/api'`)
    expect(config).toContain('plugins: [pluginTs(), pluginZod()]')
    expect((JSON.parse(await readFile(path.join(cwd, 'package.json'), 'utf8')) as { scripts: unknown }).scripts).toStrictEqual({ generate: 'kubb generate' })
    expect(output.slice(0, 3)).toStrictEqual([
      expect.stringContaining('Installed kubb @acme/kubb-plugin-ts @acme/kubb-plugin-zod with npm'),
      expect.stringContaining('Installed zod with npm'),
      expect.stringContaining('Wrote kubb.config.ts'),
    ])
    expect(output.at(-1)).toBe('Kubb is set up, but the first run failed. Fix the error, then run npm run generate.')
    expect(vi.mocked(clack.select)).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(1)
  })

  it('returns what it set up with json, and prints nothing', async () => {
    const result = await run({ yes: true, input: './openapi.yaml', plugins: 'ts', output: 'src/api', dryRun: off, json: true })

    expect(output).toStrictEqual([])
    expect(install).toHaveBeenCalledOnce()
    expect(await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).toContain('plugins: [pluginTs()]')
    // The first run fails here, since the plugin is not installed for real.
    expect(result).toMatchObject({ status: 'warning', dryRun: false, outcomes: [{ status: 'warning', message: 'First run failed' }] })
  })

  it('leaves a runtime library the project lists at its version', async () => {
    await writeFile(path.join(cwd, 'package.json'), JSON.stringify({ name: 'app', dependencies: { zod: '^4.1.0' } }))

    await run({ yes: true, input: './openapi.yaml', plugins: 'zod', output: 'src/api', dryRun: off })

    expect(install).toHaveBeenCalledOnce()
  })

  it('keeps the setup and names the runtime libraries when their install fails', async () => {
    install.mockResolvedValueOnce().mockRejectedValueOnce(new Error('ERESOLVE could not resolve'))

    await run({ yes: true, input: './openapi.yaml', plugins: 'zod', output: 'src/api', dryRun: off })

    const printed = output.join('\n')
    expect(await readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).toContain('plugins: [pluginZod()]')
    expect(printed).toContain('Could not install zod@^4.0.0: ERESOLVE could not resolve')
    expect(printed).toContain("Add zod@^4.0.0 to your app's dependencies.")
    expect(process.exitCode).toBe(1)
  })

  it('prints the help of a failure during setup', async () => {
    install.mockRejectedValueOnce(
      new Diagnostics.Error({ code: Diagnostics.code.missingDependency, severity: 'error', message: 'npm is missing.', help: 'Install npm.' }),
    )
    vi.spyOn(process, 'exit').mockImplementation(() => undefined as never)

    await run({ yes: true, input: './openapi.yaml', plugins: 'ts', output: 'src/api', dryRun: off })

    expect(output.join('\n')).toContain('fix: Install npm.')
    expect(process.exit).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(1)
  })

  it.each([
    { label: 'the default plugin does not support this Kubb version', plugins: undefined, expected: '"plugin-ts" requires Kubb >=99' },
    { label: 'a plugin is not in the registry', plugins: 'zod,nope', expected: 'Not in the Kubb registry: nope.' },
  ])('says why and installs nothing when $label', async ({ plugins, expected }) => {
    stubFetch({ body: registryIndex([official('plugin-ts', { compatibility: { kubb: '>=99' } }), official('plugin-zod', { export: 'pluginZod' })]) })

    await run({ yes: true, plugins, dryRun: off })

    expect(output.join('\n')).toContain(expected)
    expect(install).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(1)
  })

  it('uses the found spec and writes nothing in a dry run', async () => {
    await run({ yes: true, dryRun: on })

    expect(install).not.toHaveBeenCalled()
    await expect(readFile(path.join(cwd, 'kubb.config.ts'), 'utf8')).rejects.toThrow('ENOENT')
    expect(output.at(-1)).toBe('Kubb is set up. Run npm run generate after changing the spec.')
    expect(process.exitCode).toBeUndefined()
  })

  it('creates no package.json in a dry run', async () => {
    await rm(path.join(cwd, 'package.json'))
    const init = vi.spyOn(PackageManager.prototype, 'init').mockResolvedValue()

    await run({ yes: true, plugins: 'ts', dryRun: on })

    expect(init).not.toHaveBeenCalled()
    expect(process.exitCode).toBeUndefined()
  })

  it('goes back to the choices when the review asks to change one', async () => {
    vi.mocked(clack.select)
      .mockResolvedValueOnce('./openapi.yaml')
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce('./openapi.yaml')
      .mockResolvedValueOnce(true)
    vi.mocked(clack.multiselect).mockResolvedValueOnce(['kubb-labs/plugin-zod']).mockResolvedValueOnce(['kubb-labs/plugin-ts', 'kubb-labs/plugin-zod'])
    vi.mocked(clack.text).mockResolvedValue('./src/gen')

    await run({ yes: false, dryRun: on })

    const reviews = output.filter((line) => line.includes('plugins: ['))
    expect(reviews).toHaveLength(2)
    expect(reviews[0]).toContain('plugins: [pluginZod()]')
    expect(reviews[0]).toMatch(/Runtime\s+zod@\^4\.0\.0/)
    expect(reviews[1]).toContain('plugins: [pluginTs(), pluginZod()]')
    expect(vi.mocked(clack.multiselect).mock.calls[0]![0].initialValues).toStrictEqual(['kubb-labs/plugin-ts'])
    expect(vi.mocked(clack.multiselect).mock.calls[1]![0].initialValues).toStrictEqual(['kubb-labs/plugin-zod'])
  })
})
