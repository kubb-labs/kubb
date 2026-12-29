import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { getErrorChain } from '@internals/utils'
import { type Adapter, Diagnostics, type ExtensionManifest, type Parser, type Plugin, type Security } from '@kubb/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExtensionEntry, JSONKubbConfig } from './protocol.ts'
import {
  assertOutputPaths,
  isStudioConfigPatch,
  mergeAdapter,
  mergeOptions,
  mergeOutput,
  mergeParsers,
  mergePlugins,
  runnerHarness,
  resolvePlugins,
  toJSONOptions,
} from './resolveConfig.ts'

const makePlugin = (name: string, options: Record<string, unknown> = {}): Plugin => ({ meta: { name }, options }) as Plugin

function extension(packageName: string, manifest: Pick<ExtensionManifest, 'kind' | 'name' | 'export'>): ExtensionEntry {
  return { package: packageName, version: '1.0.0', manifest: { displayName: 'X', description: 'X.', ...manifest } }
}

const pluginXEntry = extension('@acme/kubb-plugin-x', { kind: 'plugin', name: 'plugin-x', export: 'pluginX' })

// `mergePlugins` resolves through a real `import()`, so the packages it names are stubbed rather
// than the resolver: after the merge they are the same module.
vi.mock('@kubb/plugin-zod', () => ({ pluginZod: (options: unknown) => ({ meta: { name: 'plugin-zod' }, options }) }))
vi.mock('@kubb/plugin-barrel', () => ({ pluginBarrel: (options: unknown) => ({ meta: { name: 'plugin-barrel' }, options }) }))
vi.mock('@kubb/plugin-react-query', () => ({ pluginReactQuery: (options: unknown) => ({ meta: { name: 'plugin-react-query' }, options }) }))
vi.mock('@kubb/plugin-ts', () => ({ pluginTs: (options: unknown) => ({ meta: { name: 'plugin-ts' }, options }) }))

beforeEach(() => {
  // `vi.doMock` registrations live in the module registry, so without this they leak into every
  // later test in the file.
  vi.resetModules()
})

describe('mergePlugins', () => {
  it('merges studio options into the matching disk plugin and keeps the ones without a studio counterpart', async () => {
    const pluginTs = makePlugin('plugin-ts', { enumType: 'asConst' })
    const diskPlugins = [makePlugin('plugin-zod', { validate: true }), pluginTs]
    const studioPlugins: JSONKubbConfig['plugins'] = [{ name: '@kubb/plugin-zod', options: { validate: false } }]

    const result = await mergePlugins({ diskPlugins, studioPlugins, root: process.cwd() })

    expect(result).toStrictEqual([{ meta: { name: 'plugin-zod' }, options: { validate: false } }, pluginTs])
  })

  it('appends resolved studio plugins not present in disk config', async () => {
    const diskPlugins = [makePlugin('plugin-zod', { validate: true })]
    const studioPlugins: JSONKubbConfig['plugins'] = [
      { name: '@kubb/plugin-zod', options: { validate: false } },
      { name: '@kubb/plugin-ts', options: { enumType: 'enum' } },
    ]

    const result = await mergePlugins({ diskPlugins, studioPlugins, root: process.cwd() })

    expect(result).toHaveLength(2)
    expect(result?.[0]).toMatchObject({ meta: { name: 'plugin-zod' } })
    expect(result?.[1]).toMatchObject({ meta: { name: 'plugin-ts' }, options: { enumType: 'enum' } })
  })

  it('keeps disk macros and resolver functions when studio echoes back their JSON copy', async () => {
    const macro = { name: 'camelCaseSchemaProperties', schema: (node: unknown) => node }
    const baseName = ({ name }: { name: string }) => `${name}.gen.ts`
    const diskPlugins = [makePlugin('plugin-ts', { macros: [macro], resolver: { file: { baseName } }, syntaxType: 'type' })]
    const studioPlugins: JSONKubbConfig['plugins'] = [
      { name: '@kubb/plugin-ts', options: { macros: [{ name: 'camelCaseSchemaProperties' }], resolver: { file: {} }, syntaxType: 'interface' } },
    ]

    const [plugin] = (await mergePlugins({ diskPlugins, studioPlugins, root: process.cwd() })) ?? []

    expect(plugin?.options).toStrictEqual({ macros: [macro], resolver: { file: { baseName } }, syntaxType: 'interface' })
  })

  it('keeps a plugin defined in the project when Studio echoes its options back unchanged', async () => {
    const local = makePlugin('plugin-zod-operations', { tag: 'pet', name: () => 'x' })

    expect(
      await mergePlugins({ diskPlugins: [local], studioPlugins: [{ name: 'plugin-zod-operations', options: { tag: 'pet' } }], root: process.cwd() }),
    ).toStrictEqual([local])
  })

  it('explains that a plugin defined in the project can only be changed on disk', async () => {
    const local = makePlugin('plugin-zod-operations', { tag: 'pet' })

    await expect(
      mergePlugins({ diskPlugins: [local], studioPlugins: [{ name: '@kubb/plugin-zod-operations', options: { tag: 'store' } }], root: process.cwd() }),
    ).rejects.toThrow('Plugin "plugin-zod-operations" is not an installed @kubb/plugin-* package or Kubb extension, so Studio cannot change its options.')
  })

  it('matches a third-party plugin by its manifest name and re-creates it with the merged options', async () => {
    vi.doMock('@acme/kubb-plugin-x', () => ({ pluginX: (options: unknown) => ({ meta: { name: 'plugin-x' }, options }) }))
    const { mergePlugins: merge } = await import('./resolveConfig.ts')

    const result = await merge({
      diskPlugins: [makePlugin('plugin-x', { mode: 'a' })],
      studioPlugins: [{ name: '@acme/kubb-plugin-x', options: { mode: 'b' } }],
      extensions: new Map([['@acme/kubb-plugin-x', pluginXEntry]]),
      root: process.cwd(),
    })

    expect(result).toStrictEqual([{ meta: { name: 'plugin-x' }, options: { mode: 'b' } }])
  })

  describe('disabled plugin entries', () => {
    it('drops a disk plugin that studio explicitly disabled', async () => {
      const diskPlugins = [makePlugin('plugin-zod', { validate: true }), makePlugin('plugin-ts', { enumType: 'asConst' })]
      const studioPlugins: JSONKubbConfig['plugins'] = [{ name: '@kubb/plugin-ts', disabled: true }]

      const result = await mergePlugins({ diskPlugins, studioPlugins, root: process.cwd() })

      expect(result).toHaveLength(1)
      expect(result?.[0]?.meta.name).toBe('plugin-zod')
    })
  })
})

describe('mergeOptions', () => {
  it('lets studio override JSON values, merging plain objects key by key', () => {
    expect(
      mergeOptions({ output: { path: 'types', barrel: false }, exclude: [{ type: 'tag', pattern: 'a' }] }, { output: { path: 'models' }, exclude: [] }),
    ).toStrictEqual({
      output: { path: 'models', barrel: false },
      exclude: [],
    })
  })

  it('drops unsafe keys at any depth from a value the disk does not have', () => {
    const merged = mergeOptions(
      {},
      JSON.parse('{"group":{"__proto__":{"polluted":true},"type":"tag"},"exclude":[{"constructor":1,"type":"tag"}]}') as Record<string, unknown>,
    )

    expect(merged).toStrictEqual({ group: { type: 'tag' }, exclude: [{ type: 'tag' }] })
    expect(Object.getPrototypeOf(merged.group)).toBe(Object.prototype)
  })

  it('unsets a disk value when studio sends null, so the factory default applies', () => {
    expect(mergeOptions({ emptySchemaType: 'any', unknownType: 'void' }, { emptySchemaType: null })).toStrictEqual({ unknownType: 'void' })
  })

  it('ignores keys that would reach the prototype', () => {
    const studio = JSON.parse('{ "__proto__": { "polluted": true }, "output": { "constructor": { "x": 1 }, "path": "models" } }') as Record<string, unknown>
    const merged = mergeOptions({ output: { path: 'types' } }, studio)

    expect(merged).toStrictEqual({ output: { path: 'models' } })
    expect(Object.getPrototypeOf(merged)).toBe(Object.prototype)
  })

  it('keeps disk values that do not survive JSON', () => {
    const name = (group: string) => `${group}Controller`
    const disk = { exclude: [{ type: 'path', pattern: /^\/admin/ }], group: { type: 'tag', name } }

    expect(mergeOptions(disk, { exclude: [{ type: 'path', pattern: {} }], group: { type: 'path' } })).toStrictEqual({
      exclude: disk.exclude,
      group: { type: 'path', name },
    })
  })
})

describe('isStudioConfigPatch', () => {
  it.each([
    ['an empty object', {}],
    [
      'named plugins, parsers and an adapter object',
      { plugins: [{ name: '@kubb/plugin-ts', options: {}, disabled: false }], parsers: [{ name: 'ts' }], adapter: {} },
    ],
  ])('accepts %s', (_label, patch) => {
    expect(isStudioConfigPatch(patch)).toBe(true)
  })

  it.each([
    ['a string', 'plugins'],
    ['an array', []],
    ['plugins that are not a list', { plugins: 'plugin-ts' }],
    ['a plugin without a name', { plugins: [{ options: {} }] }],
    ['plugin options that are not an object', { plugins: [{ name: '@kubb/plugin-ts', options: 'x' }] }],
    ['parsers that are not a list', { parsers: {} }],
    ['an adapter that is a string', { adapter: 'oas' }],
    ['an input that is not a string', { input: { path: './spec.yaml' } }],
  ])('refuses %s', (_label, patch) => {
    expect(isStudioConfigPatch(patch)).toBe(false)
  })
})

describe('resolvePlugins', () => {
  it.each([
    ['the package cannot be imported', '@kubb/plugin-missing', 'Plugin "@kubb/plugin-missing" could not be loaded'],
    ['the name is not a @kubb/plugin-* package', 'my-custom-plugin', 'is not an installed Kubb plugin'],
    ['the package ships no manifest', '@acme/kubb-plugin-x', 'is not an installed Kubb plugin'],
  ])('throws when %s', async (_label, name, message) => {
    await expect(resolvePlugins({ plugins: [{ name, options: {} }], root: process.cwd() })).rejects.toThrow(message)
  })

  it('reports the load error of an installed plugin that fails to evaluate, instead of retrying', async () => {
    vi.doMock('@acme/kubb-plugin-broken', () => {
      throw Object.assign(new SyntaxError('Unexpected token in plugin-broken'), { code: 'ERR_SYNTAX' })
    })
    const { resolvePlugins: resolve } = await import('./resolveConfig.ts')

    const error = await resolve({
      plugins: [{ name: '@acme/kubb-plugin-broken' }],
      extensions: new Map([
        ['@acme/kubb-plugin-broken', extension('@acme/kubb-plugin-broken', { kind: 'plugin', name: 'plugin-broken', export: 'pluginBroken' })],
      ]),
      root: process.cwd(),
    }).catch((caught: unknown) => caught)

    expect(error).toHaveProperty('message', expect.stringContaining('is installed but failed to load'))
    expect(Diagnostics.from(error)).toMatchObject({ code: Diagnostics.code.pluginFailed })
    expect(
      getErrorChain(error)
        .map(({ message }) => message)
        .join('\n'),
    ).toContain('Unexpected token in plugin-broken')
  })

  it('reports a missing peer of an installed plugin as a load failure, not as the plugin missing', async () => {
    const project = await mkdtemp(path.join(tmpdir(), 'kubb-peer-'))
    try {
      const pkg = path.join(project, 'node_modules/@acme/kubb-plugin-peer')
      await mkdir(pkg, { recursive: true })
      await writeFile(path.join(pkg, 'package.json'), JSON.stringify({ name: '@acme/kubb-plugin-peer', type: 'module', main: 'index.js' }))
      await writeFile(path.join(pkg, 'index.js'), `import '@acme/missing-peer'\nexport const pluginPeer = () => ({ name: 'plugin-peer' })\n`)

      const error = await resolvePlugins({
        plugins: [{ name: '@acme/kubb-plugin-peer' }],
        extensions: new Map([['@acme/kubb-plugin-peer', extension('@acme/kubb-plugin-peer', { kind: 'plugin', name: 'plugin-peer', export: 'pluginPeer' })]]),
        root: project,
      }).catch((caught: unknown) => caught)

      expect(error).toHaveProperty('message', expect.stringContaining("is installed but failed to load: Cannot find package '@acme/missing-peer'"))
      expect(Diagnostics.from(error).code).toBe(Diagnostics.code.pluginFailed)
    } finally {
      await rm(project, { recursive: true, force: true })
    }
  })

  it('reports a missing peer of an installed adapter as KUBB_ADAPTER_FAILED', async () => {
    const project = await mkdtemp(path.join(tmpdir(), 'kubb-adapter-peer-'))
    try {
      const pkg = path.join(project, 'node_modules/@acme/kubb-adapter-peer')
      await mkdir(pkg, { recursive: true })
      await writeFile(path.join(pkg, 'package.json'), JSON.stringify({ name: '@acme/kubb-adapter-peer', type: 'module', main: 'index.js' }))
      await writeFile(path.join(pkg, 'index.js'), `import '@acme/missing-peer'\nexport const adapterPeer = () => ({ name: 'peer' })\n`)
      const extensions = new Map([['@acme/kubb-adapter-peer', extension('@acme/kubb-adapter-peer', { kind: 'adapter', name: 'peer', export: 'adapterPeer' })]])
      const diskAdapter = { meta: { name: 'peer' }, options: {}, parse: vi.fn() } as unknown as Adapter

      const error = await mergeAdapter({ diskAdapter, studioOptions: { validate: false }, extensions, root: project }).catch((caught: unknown) => caught)

      expect(error).toHaveProperty('message', expect.stringContaining("is installed but failed to load: Cannot find package '@acme/missing-peer'"))
      expect(Diagnostics.from(error).code).toBe(Diagnostics.code.adapterFailed)
    } finally {
      await rm(project, { recursive: true, force: true })
    }
  })

  it('refuses an installed extension that is not a plugin', async () => {
    const extensions = new Map([['@acme/kubb-adapter-x', extension('@acme/kubb-adapter-x', { kind: 'adapter', name: 'adapter-x', export: 'adapterX' })]])

    await expect(resolvePlugins({ plugins: [{ name: '@acme/kubb-adapter-x' }], extensions, root: process.cwd() })).rejects.toThrow(
      'is not an installed Kubb plugin',
    )
  })

  it('loads an installed third-party plugin through the export its manifest names', async () => {
    const pluginX = vi.fn((options: unknown) => ({ meta: { name: 'plugin-x' }, options }))
    vi.doMock('@acme/kubb-plugin-x', () => ({ pluginX, default: () => ({ name: 'wrong' }) }))
    const { resolvePlugins: resolve } = await import('./resolveConfig.ts')

    const [plugin] = await resolve({
      plugins: [{ name: '@acme/kubb-plugin-x', options: { mode: 'a' } }],
      extensions: new Map([['@acme/kubb-plugin-x', pluginXEntry]]),
      root: process.cwd(),
    })

    expect(plugin).toStrictEqual({ meta: { name: 'plugin-x' }, options: { mode: 'a' } })
  })

  it('falls back to resolving the plugin from the project root', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'kubb-root-'))
    const dir = path.join(root, 'node_modules', '@acme', 'kubb-plugin-y')
    await mkdir(dir, { recursive: true })
    await writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: '@acme/kubb-plugin-y', type: 'module', main: 'index.js' }))
    await writeFile(path.join(dir, 'index.js'), "export const pluginY = (options) => ({ meta: { name: 'plugin-y' }, options })")
    const extensions = new Map([['@acme/kubb-plugin-y', extension('@acme/kubb-plugin-y', { kind: 'plugin', name: 'plugin-y', export: 'pluginY' })]])

    try {
      await expect(resolvePlugins({ plugins: [{ name: '@acme/kubb-plugin-y' }], extensions, root })).resolves.toStrictEqual([
        { meta: { name: 'plugin-y' }, options: {} },
      ])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('drops unsafe keys from the options of a plugin only Studio names', async () => {
    const [plugin] = await resolvePlugins({
      plugins: [{ name: '@kubb/plugin-ts', options: JSON.parse('{"__proto__":{"polluted":true},"enumType":"asConst"}') as Record<string, unknown> }],
      root: process.cwd(),
    })

    expect(plugin).toStrictEqual({ meta: { name: 'plugin-ts' }, options: { enumType: 'asConst' } })
    expect(Object.getPrototypeOf((plugin as { options: object }).options)).toBe(Object.prototype)
  })
})

describe('mergeAdapter', () => {
  it('re-invokes the same @kubb/adapter-<name> factory with merged options', async () => {
    const mockAdapterOas = vi.fn((options: unknown) => ({ meta: { name: 'oas' }, options, parse: vi.fn() }))
    vi.doMock('@kubb/adapter-oas', () => ({ adapterOas: mockAdapterOas }))
    const { mergeAdapter: merge } = await import('./resolveConfig.ts')

    const diskAdapter = { meta: { name: 'oas' }, options: { validate: true, server: { index: 0 } }, parse: vi.fn() } as unknown as Adapter

    const result = await merge({ diskAdapter, studioOptions: { server: { index: 1 } }, root: process.cwd() })

    expect(mockAdapterOas).toHaveBeenCalledWith({ validate: true, server: { index: 1 } })
    expect(result).toStrictEqual({ meta: { name: 'oas' }, options: { validate: true, server: { index: 1 } }, parse: expect.any(Function) })
  })
})

describe('mergeParsers', () => {
  it('re-invokes the factory of the parser Studio names, found through its manifest, and keeps the others', async () => {
    const mockParserY = vi.fn((options: unknown) => ({ meta: { name: 'parser-y' }, options, match: () => true, parse: vi.fn(), print: vi.fn() }))
    vi.doMock('@acme/kubb-parser-y', () => ({ parserY: mockParserY }))
    const { mergeParsers: merge } = await import('./resolveConfig.ts')
    const parserY = {
      meta: { name: 'parser-y' },
      options: { indent: 2, quote: 'single' },
      match: expect.any(Function),
      parse: vi.fn(),
      print: vi.fn(),
    } as unknown as Parser
    const parserTsx = { meta: { name: 'tsx' }, match: () => true, parse: vi.fn(), print: vi.fn() } as unknown as Parser
    const extensions = new Map([['@acme/kubb-parser-y', extension('@acme/kubb-parser-y', { kind: 'parser', name: 'parser-y', export: 'parserY' })]])

    const result = await merge({
      diskParsers: [parserY, parserTsx],
      studioParsers: [{ name: '@acme/kubb-parser-y', options: { indent: 4 } }],
      extensions,
      root: process.cwd(),
    })

    expect(mockParserY).toHaveBeenCalledWith({ indent: 4, quote: 'single' })
    expect(result[0]).toMatchObject({ options: { indent: 4, quote: 'single' } })
    expect(result[1]).toBe(parserTsx)
  })

  it('refuses an override for a parser no installed package provides, instead of dropping it', async () => {
    const parserTsx = { meta: { name: 'tsx' }, match: () => true, parse: vi.fn(), print: vi.fn() } as unknown as Parser

    const error = await mergeParsers({ diskParsers: [parserTsx], studioParsers: [{ name: 'tsx', options: { indent: 4 } }], root: process.cwd() }).catch(
      (caught: unknown) => caught,
    )

    expect(error).toHaveProperty('message', expect.stringContaining('The parser "tsx" is not an installed Kubb extension'))
    // A parser is not a plugin, so the error does not claim KUBB_PLUGIN_NOT_FOUND.
    expect(Diagnostics.from(error).code).toBe(Diagnostics.code.moduleNotFound)
  })
})

describe('mergeOutput', () => {
  const output = { path: './gen', postGenerate: ['npm run typecheck'] }

  it('merges Studio overrides but keeps the output folder and commands', () => {
    expect(mergeOutput({ output, studio: { path: '/etc', format: 'biome', postGenerate: ['rm -rf /'] } })).toStrictEqual({ ...output, format: 'biome' })
    expect(mergeOutput({ output, studio: { postGenerate: null, lint: false } })).toStrictEqual({ ...output, lint: false })
  })

  it('drops values an option does not take', () => {
    expect(mergeOutput({ output, studio: { clean: 'false', format: 'gofmt', barrel: { type: 'named', nested: true }, plugins: [] } })).toStrictEqual(output)
    expect(mergeOutput({ output: { ...output, clean: true }, studio: { clean: null, barrel: { type: 'all' } } })).toStrictEqual({
      ...output,
      barrel: { type: 'all' },
    })
  })
})

describe('toJSONOptions', () => {
  it('leaves out functions, so nothing callable reaches Studio', () => {
    const options = { output: { path: 'types' }, group: { type: 'tag', name: (group: string) => group }, pattern: /x/, big: 1n, macros: [() => 1] }

    expect(toJSONOptions(options)).toStrictEqual({ output: { path: 'types' }, group: { type: 'tag' }, pattern: {}, macros: [null] })
  })
})

describe('runnerHarness', () => {
  const project = { runnerType: 'user', root: '/project' } as const
  const privateUrl = 'http://10.0.0.5/pet.yaml'
  const hostAllowed: Security = { net: { allow: ['10.0.0.5'] } }
  // A refusal has the code; an allowed path that does not exist fails as a missing file.
  const reads = (harness: ReturnType<typeof runnerHarness>, file: string) =>
    harness.read(file).then(
      () => true,
      (error: unknown) => !(error instanceof Diagnostics.Error),
    )

  it.each([
    ['a project runner to its root', project, { '/project/pet.yaml': true, '/specs/pet.yaml': false }],
    ['a project runner to the folder of its own file input too', { ...project, input: '../specs/openapi.yaml' }, { '/specs/pet.yaml': true }],
    [
      'a project runner whose config reads any folder to every file but a secret one',
      { ...project, security: { read: true } },
      { '/specs/pet.yaml': true, '/specs/.env': false },
    ],
    [
      'a managed runner to no file, whatever the config allows',
      { ...project, runnerType: 'managed', security: { read: true } },
      { '/project/pet.yaml': false },
    ],
    [
      'a managed runner to its checkout alone',
      { ...project, runnerType: 'managed', checkoutDir: '/checkout' },
      { '/checkout/pet.yaml': true, '/project/pet.yaml': false },
    ],
  ] as const)('limits %s', async (_label, options, expected) => {
    const harness = runnerHarness(options)

    for (const [file, allowed] of Object.entries(expected)) {
      await expect(reads(harness, file), file).resolves.toBe(allowed)
    }
  })

  it.each([
    ['a project runner', project, false],
    ['a project runner whose config allows the host', { ...project, security: hostAllowed }, true],
    ['a managed runner, whatever the config allows', { ...project, runnerType: 'managed', security: { net: true } }, false],
  ] as const)('reaches a private host on %s: %s', (_label, options, expected) => {
    expect(runnerHarness(options).allows(privateUrl)).toBe(expected)
  })

  it('trusts the host of the URL input of a project runner, and no other host', () => {
    const harness = runnerHarness({ ...project, input: 'http://10.0.0.5/openapi.yaml' })

    expect(harness.allows('http://10.0.0.5/schemas/pet.yaml')).toBe(true)
    expect(harness.allows('http://10.0.0.6/openapi.yaml')).toBe(false)
  })
})

describe('assertOutputPaths', () => {
  function check(options: Record<string, unknown>, diskPlugins: Array<Plugin> = []) {
    return () => assertOutputPaths({ plugins: [makePlugin('plugin-ts', options)], diskPlugins, root: '/project', outputPath: 'src/gen' })
  }

  it('refuses a path Studio sends outside the output folder, also inside `override`', () => {
    const run = check({ output: { path: '../../../../home/alice/.ssh/authorized_keys' } })

    expect(run).toThrow('Plugin "plugin-ts" would write to "/home/alice/.ssh/authorized_keys", outside the output folder "/project/src/gen".')
    expect(run).toThrow(expect.objectContaining({ diagnostic: expect.objectContaining({ code: Diagnostics.code.pathTraversal }) }))
    expect(check({ output: { path: 'types' }, override: [{ type: 'tag', pattern: 'pet', options: { output: { path: '/etc/cron.d/kubb' } } }] })).toThrow(
      'would write to "/etc/cron.d/kubb"',
    )
    expect(check({ output: { path: 'types' } })).not.toThrow()
  })

  it('allows a path outside the project root that the config file sets itself', () => {
    expect(check({ output: { path: '../../../shared/types' } }, [makePlugin('plugin-ts', { output: { path: '../../../shared/types' } })])).not.toThrow()
  })
})
