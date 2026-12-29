import { mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as installedPackages from './installedPackages.ts'
import { serializeConfig, hashInputs, outputToolPackages } from './lockfileInputs.ts'
import type { Config } from './types.ts'

// `exists` as under Bun, where it is `false` for a directory.
vi.mock('@internals/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@internals/utils')>()),
  exists: async (file: string) => statSync(file, { throwIfNoEntry: false })?.isFile() ?? false,
}))

const makeConfig = (config: Partial<Config> & Record<string, unknown> = {}) =>
  ({ root: '/project', output: { path: './gen' }, plugins: [], ...config }) as Config

describe('serializeConfig', () => {
  it.each([
    ['an option', { output: { path: './other' } }],
    ['the body of a function', { plugins: [{ name: 'plugin', transform: (): string => 'b' }] }],
    ['a plugin option named root', { plugins: [{ name: 'plugin', transform: (): string => 'a', options: { root: './other' } }] }],
  ])('changes when %s changes', (_name, change) => {
    const base = makeConfig({ plugins: [{ name: 'plugin', transform: () => 'a' }] as never })

    expect(serializeConfig(makeConfig(change as never))).not.toBe(serializeConfig(base))
  })

  it('is the same on another machine: the root is left out', () => {
    const here = makeConfig({ root: '/home/a/project', input: '/home/a/project/openapi.yaml' })
    const there = makeConfig({ root: '/srv/b', input: '/srv/b/openapi.yaml' })

    expect(serializeConfig(here)).toBe(serializeConfig(there))
  })

  it('writes out a config that refers to itself', () => {
    const plugin: Record<string, unknown> = { name: 'plugin' }
    plugin.self = plugin

    expect(serializeConfig(makeConfig({ plugins: [plugin] as never }))).toContain('[circular]')
  })

  it('returns null for a config with a getter that throws', () => {
    const plugin = {
      get options(): never {
        throw new Error('not ready')
      },
    }

    expect(serializeConfig(makeConfig({ plugins: [plugin] as never }))).toBeNull()
  })

  it('reads only the name and options of the adapter, not the document it parsed', () => {
    const adapter = (document: unknown) => ({ name: 'oas', options: { validate: true }, document, sources: document ? ['/project/openapi.yaml'] : [] })

    expect(serializeConfig(makeConfig({ adapter: adapter({ openapi: '3.0.3' }) as never }))).toBe(
      serializeConfig(makeConfig({ adapter: adapter(null) as never })),
    )
  })

  it('is the same for a config file checked out with CRLF line endings', () => {
    const lf = makeConfig({ plugins: [{ name: 'plugin', transform: 'function () {\n  return 1\n}' }] as never })
    const crlf = makeConfig({ plugins: [{ name: 'plugin', transform: 'function () {\r\n  return 1\r\n}' }] as never })

    expect(serializeConfig(crlf)).toBe(serializeConfig(lf))
  })
})

describe('outputToolPackages', () => {
  it.each([
    ['no tool', { format: false, lint: false } as const, []],
    ['the named tools', { format: 'prettier', lint: 'eslint' } as const, ['prettier', 'eslint']],
    ['one package for a tool that formats and lints', { format: 'biome', lint: 'biome' } as const, ['@biomejs/biome']],
    ['every tool auto can pick', { format: 'auto', lint: false } as const, ['oxfmt', '@biomejs/biome', 'prettier']],
    ['no package for bun', { format: 'bun', lint: 'bun' } as const, []],
  ])('returns %s', (_name, output, expected) => {
    expect(outputToolPackages(output)).toStrictEqual(expected)
  })
})

describe('hashInputs', () => {
  const roots: Array<string> = []

  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  })

  function project() {
    const root = mkdtempSync(join(tmpdir(), 'kubb-inputs-'))
    roots.push(root)
    writeFileSync(join(root, 'openapi.yaml'), 'openapi: 3.0.3\ninfo: {}')
    writeFileSync(join(root, 'package.json'), '{}')

    return root
  }

  it('lists the sources by their path from the root', async () => {
    const root = project()

    expect(await hashInputs({ root, configText: '{}', sources: [join(root, 'openapi.yaml')] })).toStrictEqual({
      hash: expect.stringMatching(/^[0-9a-f]{64}$/),
      sources: ['openapi.yaml'],
    })
  })

  it.each([
    ['a source file', (root: string) => void writeFileSync(join(root, 'openapi.yaml'), 'openapi: 3.1.0'), '{}'],
    ['the config', () => {}, '{"output":{}}'],
    ['a Kubb package', (root: string) => void writeFileSync(join(root, 'package.json'), JSON.stringify({ dependencies: { '@kubb/plugin-ts': '*' } })), '{}'],
  ])('changes when %s changes', async (_name, change, configText) => {
    const root = project()
    const sources = ['openapi.yaml']
    const before = await hashInputs({ root, configText: '{}', sources })
    change(root)

    expect((await hashInputs({ root, configText, sources }))?.hash).not.toBe(before?.hash)
  })

  it('is the same for a spec checked out with CRLF line endings', async () => {
    const root = project()
    const before = await hashInputs({ root, configText: '{}', sources: ['openapi.yaml'] })
    writeFileSync(join(root, 'openapi.yaml'), 'openapi: 3.0.3\r\ninfo: {}')

    expect(await hashInputs({ root, configText: '{}', sources: ['openapi.yaml'] })).toStrictEqual(before)
  })

  it('counts the packages of a workspace root above the project', async () => {
    const workspace = project()
    const root = join(workspace, 'packages', 'api')
    mkdirSync(root, { recursive: true })
    const before = await hashInputs({ root, configText: '{}', sources: [] })
    writeFileSync(join(workspace, 'package.json'), JSON.stringify({ dependencies: { '@kubb/plugin-ts': '*' } }))

    expect(before).not.toBeNull()
    expect((await hashInputs({ root, configText: '{}', sources: [] }))?.hash).not.toBe(before?.hash)
  })

  it.each([
    ['a .git directory', (dir: string) => mkdirSync(join(dir, '.git'))],
    ['a pnpm-workspace.yaml', (dir: string) => writeFileSync(join(dir, 'pnpm-workspace.yaml'), 'packages: []')],
    ['a package.json that sets workspaces', (dir: string) => writeFileSync(join(dir, 'package.json'), JSON.stringify({ workspaces: ['packages/*'] }))],
  ])('leaves out a package.json above the workspace root marked by %s', async (_name, mark) => {
    const outside = project()
    const root = join(outside, 'repo')
    mkdirSync(root)
    writeFileSync(join(root, 'package.json'), '{}')
    mark(root)
    const before = await hashInputs({ root, configText: '{}', sources: [] })
    writeFileSync(join(outside, 'package.json'), JSON.stringify({ dependencies: { vitest: '*' } }))

    expect(before).not.toBeNull()
    expect((await hashInputs({ root, configText: '{}', sources: [] }))?.hash).toBe(before?.hash)
  })

  /** A project with `name` installed at 1.0.0, and a way to install another version of it. */
  function installedProject({ name, manifest = {} }: { name: string; manifest?: Record<string, unknown> }) {
    const root = project()
    const installed = join(root, 'node_modules', name)
    mkdirSync(installed, { recursive: true })
    writeFileSync(join(root, 'package.json'), JSON.stringify({ dependencies: { [name]: '^1.0.0' } }))
    const install = (version: string) => {
      writeFileSync(join(installed, 'package.json'), JSON.stringify({ name, version, ...manifest }))
      // A different length per version, so the change shows even where file times are coarse.
      writeFileSync(join(root, 'package-lock.json'), JSON.stringify({ version }))
    }
    install('1.0.0')

    return { root, install }
  }

  it.each([
    ['a Kubb package', { name: '@kubb/plugin-ts' }],
    ['a package that depends on Kubb', { name: 'acme-plugin', manifest: { peerDependencies: { '@kubb/core': '*' } } }],
  ])('changes when an install changes the version of %s', async (_name, options) => {
    const { root, install } = installedProject(options)
    const before = await hashInputs({ root, configText: '{}', sources: [] })
    install('1.10.0')

    expect((await hashInputs({ root, configText: '{}', sources: [] }))?.hash).not.toBe(before?.hash)
  })

  it('is the same when an install changes the version of a dependency that does not generate', async () => {
    const { root, install } = installedProject({ name: 'left-pad' })
    const before = await hashInputs({ root, configText: '{}', sources: [] })
    install('1.10.0')

    expect(before).not.toBeNull()
    expect((await hashInputs({ root, configText: '{}', sources: [] }))?.hash).toBe(before?.hash)
  })

  it('counts the formatter only for an output that runs it', async () => {
    const { root, install } = installedProject({ name: 'oxfmt' })
    const tools = outputToolPackages({ format: 'oxfmt', lint: false })
    const before = {
      without: await hashInputs({ root, configText: '{}', sources: [] }),
      with: await hashInputs({ root, configText: '{}', sources: [], tools }),
    }
    install('1.10.0')

    expect((await hashInputs({ root, configText: '{}', sources: [] }))?.hash).toBe(before.without?.hash)
    expect((await hashInputs({ root, configText: '{}', sources: [], tools }))?.hash).not.toBe(before.with?.hash)
  })

  it('changes when a linked workspace package changes its version without an install', async () => {
    const root = project()
    const linked = join(root, 'lib')
    mkdirSync(linked)
    mkdirSync(join(root, 'node_modules', '@acme'), { recursive: true })
    symlinkSync(linked, join(root, 'node_modules', '@acme', 'lib'), 'dir')
    writeFileSync(join(root, 'package.json'), JSON.stringify({ dependencies: { '@acme/lib': 'workspace:*' } }))
    writeFileSync(join(linked, 'package.json'), JSON.stringify({ name: '@acme/lib', version: '1.0.0', peerDependencies: { kubb: '*' } }))
    const before = await hashInputs({ root, configText: '{}', sources: [] })
    writeFileSync(join(linked, 'package.json'), JSON.stringify({ name: '@acme/lib', version: '1.1.0', peerDependencies: { kubb: '*' } }))

    expect((await hashInputs({ root, configText: '{}', sources: [] }))?.hash).not.toBe(before?.hash)
  })

  it('caches the version of a linked package as read with its manifest, even when the manifest changes during the read', async () => {
    const linkedProject = (version: string) => {
      const root = project()
      const linked = join(root, 'lib')
      mkdirSync(linked)
      mkdirSync(join(root, 'node_modules', '@acme'), { recursive: true })
      symlinkSync(linked, join(root, 'node_modules', '@acme', 'lib'), 'dir')
      writeFileSync(join(root, 'package.json'), JSON.stringify({ dependencies: { '@acme/lib': 'workspace:*' } }))
      writeFileSync(join(linked, 'package.json'), JSON.stringify({ name: '@acme/lib', version, peerDependencies: { kubb: '*' } }))
      return { root, linked }
    }
    const expected = await hashInputs({ root: linkedProject('1.1.0').root, configText: '{}', sources: [] })
    const { root, linked } = linkedProject('1.0.0')
    const readInstalledPackageDirs = installedPackages.readInstalledPackageDirs
    using spy = vi.spyOn(installedPackages, 'readInstalledPackageDirs').mockImplementationOnce(async (options) => {
      const installed = await readInstalledPackageDirs(options)
      writeFileSync(join(linked, 'package.json'), JSON.stringify({ name: '@acme/lib', version: '1.1.0', peerDependencies: { kubb: '*' } }))
      return installed
    })

    await hashInputs({ root, configText: '{}', sources: [] })

    expect(spy).toHaveBeenCalledTimes(1)
    expect((await hashInputs({ root, configText: '{}', sources: [] }))?.hash).toBe(expected?.hash)
  })

  it('reads the installed packages once while no package.json and no install changes', async () => {
    const root = project()
    using readInstalledPackages = vi.spyOn(installedPackages, 'readInstalledPackageDirs')

    const first = await hashInputs({ root, configText: '{}', sources: [] })
    const second = await hashInputs({ root, configText: '{}', sources: [] })

    expect(second).toStrictEqual(first)
    expect(readInstalledPackages).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['a URL', 'https://example.com/openapi.yaml', undefined],
    ['a file saved after the build started', 'openapi.yaml', 0],
  ])('returns null for %s, which cannot be compared', async (_name, source, since) => {
    expect(await hashInputs({ root: project(), configText: '{}', sources: [source], since })).toBeNull()
  })

  it('compares a file saved in the millisecond the build started', async () => {
    const root = project()
    // 0.75 ms after `since`, as `Date.now()` rounds down and a file time does not.
    utimesSync(join(root, 'openapi.yaml'), 1_700_000_000.12375, 1_700_000_000.12375)

    expect(await hashInputs({ root, configText: '{}', sources: ['openapi.yaml'], since: 1_700_000_000_123 })).not.toBeNull()
    expect(await hashInputs({ root, configText: '{}', sources: ['openapi.yaml'], since: 1_700_000_000_122 })).toBeNull()
  })

  it('returns null without a package.json, since the installed versions are unknown', async () => {
    const root = project()
    rmSync(join(root, 'package.json'))

    expect(await hashInputs({ root, configText: '{}', sources: ['openapi.yaml'] })).toBeNull()
  })
})
