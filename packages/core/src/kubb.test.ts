import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { write } from '@internals/utils'
import { ast, type OperationNode, type SchemaNode } from '@kubb/ast'
import { createMockedAdapter } from '@kubb/core/mocks'
import { afterEach, describe, expect, it, test, vi } from 'vitest'
import { createKubb, Kubb } from './kubb.ts'
import { type Diagnostic, Diagnostics } from './diagnostics.ts'
import { defineExtension } from './extension.ts'
import type { Config, KubbHooks, UserConfig } from './types.ts'
import type { Adapter } from './adapter.ts'
import type { Filter, Plugin } from './plugin.ts'
import { Hookable } from './hookable.ts'
import type { KubbEvent, KubbEventPayloads, KubbEventType } from './kubbEvents.ts'
import { createRun } from './run.ts'

// Recorded but real, so a test can tell whether a rebuild wrote a file again.
vi.mock('@internals/utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@internals/utils')>()
  return { ...actual, write: vi.fn(actual.write) }
})

// Writes nothing unless a test sets `output.write`, so a build never lands in the repository.
function makeConfig({ output, ...overrides }: Partial<Config> = {}): Config {
  return {
    root: '.',
    input: './petStore.yaml',
    adapter: createMockedAdapter(),
    plugins: [],
    ...overrides,
    output: { path: './gen', write: false, ...output },
  }
}

function makeAdapter({ schemas = [], operations = [] }: { schemas?: Array<SchemaNode>; operations?: Array<OperationNode> } = {}): Adapter {
  return createMockedAdapter({
    parse: async () => ({ node: ast.factory.createInput({ schemas, operations }), document: null }),
  })
}

function makeFile(filePath: string, source: string) {
  return ast.factory.createFile({
    path: filePath,
    baseName: filePath.split('/').pop() as `${string}.${string}`,
    sources: [ast.factory.createSource({ nodes: [ast.factory.createText(source)] })],
    imports: [],
    exports: [],
  })
}

/**
 * A plugin whose visitor emits one file per schema node, under `/gen/<plugin>/`.
 */
function makeSchemaPlugin(name: string, onSchema?: (node: SchemaNode) => void): Plugin {
  return defineExtension({
    kind: 'plugin',
    meta: { name },
    setup: () => ({
      visitor: {
        async visit(node, ctx) {
          if (node.kind !== 'Schema') return
          onSchema?.(node)
          await ctx.dispatch({ result: [makeFile(`/gen/${name}/${node.name}.ts`, `export const ${name.replaceAll('-', '_')} = null`)], pointer: node.pointer })
        },
      },
    }),
  })()
}

const roots: Array<string> = []

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})

function tempRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kubb-generate-'))
  roots.push(root)

  return root
}

function makeSchemas(count: number, prefix = 'Schema'): Array<SchemaNode> {
  return Array.from({ length: count }, (_, i) => ast.factory.createSchema({ name: `${prefix}${i}`, type: 'string' }))
}

type EventOf<TType extends KubbEventType> = KubbEvent & { type: TType; data: KubbEventPayloads[TType] }

function ofType<TType extends KubbEventType>({ events, type }: { events: Array<KubbEvent>; type: TType }): Array<EventOf<TType>> {
  return events.filter((event): event is EventOf<TType> => event.type === type)
}

describe('createKubb', () => {
  const pluginMocks = {
    buildStart: vi.fn(),
    resolvePath: vi.fn(),
  } as const

  const file = makeFile('hello/world.json', `{ "hello": "world" }`)
  const plugin = defineExtension({
    kind: 'plugin',
    meta: { name: 'plugin' },
    setup() {
      pluginMocks.buildStart()
      return { files: [file] }
    },
  })()

  const config = makeConfig({ output: { path: './gen', clean: true }, plugins: [plugin] as unknown as Array<Plugin> })

  afterEach(() => {
    Object.keys(pluginMocks).forEach((key) => {
      const mock = pluginMocks[key as keyof typeof pluginMocks]

      mock.mockClear()
    })
  })

  test('moves inline files into the files that import them and does not write the virtual file', async () => {
    const { createFile, createImport, createSource, createText, createType } = ast.factory
    const types = createFile({
      path: '/gen/types/AddPet.ts',
      baseName: 'AddPet.ts',
      inline: true,
      sources: [createSource({ name: 'AddPetBody', space: 'type', nodes: [createType({ name: 'AddPetBody', nodes: [createText('{ name: string }')] })] })],
    })
    const client = createFile({
      path: '/gen/clients/addPet.ts',
      baseName: 'addPet.ts',
      imports: [
        createImport({
          names: [{ name: 'AddPetBody' }, { name: 'AddPetStatus404' }, { name: 'AddPetStatus500' }],
          path: '/gen/types/AddPet.ts',
          root: '/gen/clients/addPet.ts',
        }),
      ],
      sources: [createSource({ nodes: [createText('export function addPet(body: AddPetBody, status: AddPetStatus404 | AddPetStatus500) {}')] })],
    })
    const injector = defineExtension({
      kind: 'plugin',
      meta: { name: 'injector' },
      setup: () => ({ files: [types, client] }),
    })()

    const { files, diagnostics } = await createKubb(makeConfig({ plugins: [injector] as unknown as Array<Plugin> }), {
      hooks: new Hookable<KubbHooks>(),
    }).generate({ throwOnError: false })

    expect(files.map(({ path, imports, sources }) => ({ path, imports, code: sources[0]?.nodes })).filter(({ path }) => path.startsWith('/gen/'))).toEqual([
      {
        path: '/gen/clients/addPet.ts',
        imports: [],
        code: [{ kind: 'Text', value: 'export function addPet(body: ({ name: string }), status: AddPetStatus404 | AddPetStatus500) {}' }],
      },
    ])
    // Both missing names survive `Diagnostics.dedupe`, in one diagnostic.
    const inlineFailed = diagnostics.filter((diagnostic) => 'code' in diagnostic && diagnostic.code === Diagnostics.code.inlineFailed)
    expect(inlineFailed).toEqual([expect.objectContaining({ severity: 'error', message: expect.stringMatching(/AddPetStatus404[\s\S]*AddPetStatus500/) })])
  })

  it('fails the build when settle rejects with a warning', async () => {
    const settle = async () => {
      throw new Diagnostics.Error({ code: Diagnostics.code.adapterFailed, severity: 'warning', message: 'check failed' })
    }

    const { diagnostics } = await createKubb(makeConfig({ adapter: { ...createMockedAdapter(), settle } }), { hooks: new Hookable<KubbHooks>() }).generate({
      throwOnError: false,
    })

    expect(diagnostics).toContainEqual(expect.objectContaining({ severity: 'error', message: 'check failed' }))
  })

  it('reports a crash in settle with the adapter that threw it', async () => {
    const crash = (): never => {
      throw new Error('boom')
    }
    const injector = defineExtension({
      kind: 'plugin',
      meta: { name: 'injector' },
      setup: () => ({ files: [{ path: '/gen/pet.ts', baseName: 'pet.ts', sources: [] }] }),
    })()
    const config = makeConfig({ plugins: [injector] as unknown as Array<Plugin> })

    const hooks = new Hookable<KubbHooks>()
    const onBuildEnd = vi.fn()
    hooks.hook('kubb:build:end', onBuildEnd)

    const { diagnostics } = await createKubb({ ...config, adapter: { ...config.adapter!, settle: async () => crash() } }, { hooks }).generate({
      throwOnError: false,
    })

    expect(onBuildEnd).not.toHaveBeenCalled()
    expect(
      diagnostics
        .filter(({ severity }) => severity === 'error')
        .map(({ code }) => code)
        .sort(),
    ).toStrictEqual([Diagnostics.code.adapterFailed])
  })

  test('stops mid-build when its signal aborts during parsing', async () => {
    const controller = new AbortController()
    let releaseParse: (() => void) | undefined
    const parseStarted = new Promise<void>((resolve) => {
      releaseParse = resolve
    })

    const waitingAdapter = createMockedAdapter({
      parse: async (_source, { signal } = {}) => {
        releaseParse?.()
        await delay(50)
        signal?.throwIfAborted()
        return { node: ast.factory.createInput(), document: null }
      },
    })

    const promise = createKubb(makeConfig({ adapter: waitingAdapter, plugins: config.plugins }), {
      hooks: new Hookable<KubbHooks>(),
      signal: controller.signal,
    }).generate()

    await parseStarted
    controller.abort(new Error('Canceled'))

    await expect(promise).rejects.toThrow('Canceled')
  })

  // A nonexistent temp dir as root, so a regression in the guard can only touch a throwaway path.
  test('output.clean raises a KUBB_CLEAN_ROOT diagnostic when the output is the project root', async () => {
    const root = path.join(os.tmpdir(), 'kubb-clean-guard')
    const kubb = createKubb(makeConfig({ ...config, root, output: { path: '.', clean: true } }), { hooks: new Hookable<KubbHooks>() })

    await expect(kubb.generate()).rejects.toMatchObject({
      errors: [{ name: 'DiagnosticError', diagnostic: { code: Diagnostics.code.cleanRoot, severity: 'error', location: { kind: 'config' } } }],
    })
  })

  it('raises a KUBB_INCOMPATIBLE_EXTENSION diagnostic when a plugin requires a newer Kubb', async () => {
    const future = defineExtension({ kind: 'plugin', meta: { name: 'plugin-future', compatibility: { kubb: '>=99' } } })()
    const kubb = createKubb(makeConfig({ ...config, plugins: [future] }), { hooks: new Hookable<KubbHooks>() })

    await expect(kubb.generate()).rejects.toMatchObject({
      errors: [
        {
          name: 'DiagnosticError',
          diagnostic: { code: Diagnostics.code.incompatibleExtension, severity: 'error', plugin: 'plugin-future', location: { kind: 'config' } },
        },
      ],
    })
  })

  it('fails with KUBB_INVALID_PLUGIN_OPTIONS naming the plugin and the filter for an invalid string pattern', async () => {
    const filtered = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-filter' },
      setup: () => ({ options: { exclude: [{ type: 'tag', pattern: '(' }] } }),
    })()

    const { diagnostics } = await createKubb(makeConfig({ ...config, plugins: [filtered] }), { hooks: new Hookable<KubbHooks>() }).generate({
      throwOnError: false,
    })

    expect(diagnostics.filter(Diagnostics.isProblem)).toMatchObject([
      {
        code: Diagnostics.code.invalidPluginOptions,
        severity: 'error',
        plugin: 'plugin-filter',
        message: expect.stringContaining('Plugin "plugin-filter" has an invalid `exclude` pattern "(" for type "tag"'),
      },
    ])
  })

  it('fails with KUBB_INVALID_PLUGIN_OPTIONS naming the entry for a filter that is not an object', async () => {
    const filtered = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-filter' },
      // A JavaScript config can pass a string where a filter object belongs.
      setup: () => ({ options: { include: ['pet'] as unknown as Array<Filter> } }),
    })()

    const { diagnostics } = await createKubb(makeConfig({ ...config, plugins: [filtered] }), { hooks: new Hookable<KubbHooks>() }).generate({
      throwOnError: false,
    })

    expect(diagnostics.filter(Diagnostics.isProblem)).toMatchObject([
      {
        code: Diagnostics.code.invalidPluginOptions,
        plugin: 'plugin-filter',
        message: 'Plugin "plugin-filter" has an `include` entry "pet" that is not a filter object.',
      },
    ])
  })

  it('names the plugin whose setup threw, so the summary counts it as failed', async () => {
    const throwingSetup = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-throws' },
      setup() {
        throw new Error('query.methods.some is not a function')
      },
    })()

    const { diagnostics } = await createKubb(makeConfig({ ...config, plugins: [throwingSetup] }), { hooks: new Hookable<KubbHooks>() }).generate({
      throwOnError: false,
    })

    expect(Diagnostics.failedPlugins(diagnostics)).toStrictEqual(['plugin-throws'])
  })

  it('fails the run when setup requires a plugin the config lacks, naming the plugin that needs it', async () => {
    const dependent = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-dependent' },
      setup(_options, ctx) {
        ctx.requirePlugin('plugin-missing')
      },
    })()

    const { diagnostics } = await createKubb(makeConfig({ ...config, plugins: [dependent] }), { hooks: new Hookable<KubbHooks>() }).generate({
      throwOnError: false,
    })

    expect(diagnostics.filter(Diagnostics.isProblem)).toStrictEqual([
      expect.objectContaining({
        code: Diagnostics.code.pluginNotFound,
        severity: 'error',
        plugin: 'plugin-dependent',
        message: 'Plugin "plugin-missing" is required by "plugin-dependent" but not found. Make sure it is included in your Kubb config.',
      }),
    ])
  })

  it('output.clean raises a KUBB_CLEAN_ROOT diagnostic when shared.path is the project root', async () => {
    const root = path.join(os.tmpdir(), 'kubb-clean-guard')
    const shared = makeConfig({ ...config, root, output: { path: './gen', clean: true }, shared: { path: '.' } })

    const [first] = await Array.fromAsync(Kubb.generate([shared, shared]))

    expect(first!.diagnostics).toContainEqual(expect.objectContaining({ code: Diagnostics.code.cleanRoot, help: expect.stringContaining('`shared.path`') }))
  })

  it('keeps the previous output when output.clean is set and the run fails before writing', async () => {
    const root = tempRoot()
    const outputFile = path.join(root, 'gen', 'previous.ts')
    fs.mkdirSync(path.dirname(outputFile))
    fs.writeFileSync(outputFile, 'export const previous = 1\n')
    const failingAdapter = createMockedAdapter({
      parse: async () => {
        throw new Error('The spec is not valid')
      },
    })

    const result = await createKubb(makeConfig({ ...config, root, adapter: failingAdapter, output: { path: './gen', clean: true, write: true } }), {
      hooks: new Hookable<KubbHooks>(),
    }).generate({ throwOnError: false })

    expect(result.success).toBe(false)
    expect(fs.readFileSync(outputFile, 'utf8')).toBe('export const previous = 1\n')
  })

  it('keeps the previous output when output.clean is set and a finalize is canceled', async () => {
    const root = tempRoot()
    const outputFile = path.join(root, 'gen', 'previous.ts')
    fs.mkdirSync(path.dirname(outputFile))
    fs.writeFileSync(outputFile, 'export const previous = 1\n')
    const controller = new AbortController()
    const canceling = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-canceling' },
      setup: () => ({
        finalize() {
          controller.abort(new Error('Canceled'))
          controller.signal.throwIfAborted()
        },
      }),
    })()

    const promise = createKubb(makeConfig({ ...config, root, plugins: [canceling], output: { path: './gen', clean: true, write: true } }), {
      hooks: new Hookable<KubbHooks>(),
      signal: controller.signal,
    }).generate()

    await expect(promise).rejects.toThrow('Canceled')
    expect(fs.readFileSync(outputFile, 'utf8')).toBe('export const previous = 1\n')
  })

  it('returns a failed plugin as one error diagnostic naming the plugin', async () => {
    const errorPlugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'errorPlugin' },
      setup() {
        throw new Error('Installation failed')
      },
    })()

    const { diagnostics } = await createKubb(makeConfig({ ...config, plugins: [errorPlugin] }), { hooks: new Hookable<KubbHooks>() }).generate({
      throwOnError: false,
    })

    const problems = diagnostics.filter(Diagnostics.isProblem)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatchObject({ plugin: 'errorPlugin', severity: 'error' })
    expect(`${problems[0]?.message} ${problems[0]?.cause?.message ?? ''}`).toContain('Installation failed')
    expect(Diagnostics.hasError(diagnostics)).toBe(true)
  })

  it('names the plugin whose finalize threw, instead of an unknown error', async () => {
    const throwing = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-barrel-like' },
      setup: () => ({
        finalize() {
          throw new Error('barrel crashed')
        },
      }),
    })()

    const { diagnostics } = await createKubb(makeConfig({ ...config, plugins: [throwing] }), { hooks: new Hookable<KubbHooks>() }).generate({
      throwOnError: false,
    })

    expect(diagnostics.filter(Diagnostics.isProblem)).toStrictEqual([
      expect.objectContaining({ code: Diagnostics.code.pluginFailed, plugin: 'plugin-barrel-like', message: expect.stringContaining('barrel crashed') }),
    ])
  })

  it('still writes the files of the other plugins when a finalize throws', async () => {
    const throwing = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-throwing' },
      setup: () => ({
        finalize() {
          throw new Error('finalize crashed')
        },
      }),
    })()

    const result = await createKubb(makeConfig({ ...config, plugins: [plugin, throwing] as unknown as Array<Plugin> }), {
      hooks: new Hookable<KubbHooks>(),
    }).generate({ throwOnError: false })

    expect(result.success).toBe(false)
    expect(result.diagnostics.filter(Diagnostics.isProblem).filter((diagnostic) => diagnostic.severity === 'error')).toStrictEqual([
      expect.objectContaining({ code: Diagnostics.code.pluginFailed, plugin: 'plugin-throwing', message: expect.stringContaining('finalize crashed') }),
    ])
    expect(result.files.filter((file) => file.text !== undefined).map((file) => file.path)).toContainEqual(expect.stringMatching(/hello\/world\.json$/))
  })

  it('keeps the printed text of each file when a kubb:build:end listener throws', async () => {
    const hooks = new Hookable<KubbHooks>()
    hooks.hook('kubb:build:end', () => {
      throw new Error('listener crashed')
    })

    const result = await createKubb(config, { hooks }).generate({ throwOnError: false })

    expect(result.success).toBe(false)
    expect(result.files.map((generated) => generated.text)).toStrictEqual(['{ "hello": "world" }'])
  })

  it('keeps no file text in the result or in kubb:generation:end when it writes to disk', async () => {
    const root = tempRoot()
    const filePath = path.join(root, 'gen/pet.ts')
    const writing = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-writing' },
      setup: () => ({ files: [makeFile(filePath, 'export const pet = 1')] }),
    })()
    const hooks = new Hookable<KubbHooks>()
    const ended: Array<boolean> = []
    hooks.hook('kubb:generation:end', ({ files }) => {
      ended.push(...files.map((generated) => Object.hasOwn(generated, 'text')))
    })

    const result = await createKubb(makeConfig({ root, output: { path: './gen', write: true }, plugins: [writing] as unknown as Array<Plugin> }), {
      hooks,
    }).generate()

    expect(fs.readFileSync(filePath, 'utf8')).toBe('export const pet = 1\n')
    expect(result.files.map((generated) => Object.hasOwn(generated, 'text'))).toStrictEqual([false])
    expect(ended).toStrictEqual([false])
  })

  it('runs finalize once per run when one instance generates twice', async () => {
    const finalize = vi.fn()
    const finalizing = defineExtension({ kind: 'plugin', meta: { name: 'plugin-finalizing' }, setup: () => ({ finalize }) })()
    const kubb = createKubb(makeConfig({ ...config, plugins: [finalizing] }), { hooks: new Hookable<KubbHooks>() })

    await kubb.generate()
    await kubb.generate()

    expect(finalize).toHaveBeenCalledTimes(2)
  })

  // Plugins generate sequentially, so `plugin:end` fires in declaration order; storage is written once at the end.
  it.each([[60, 2]])('writes all %i generated files in one batch after plugin:end fired for each of %i plugins', async (schemaCount, pluginCount) => {
    const hooks = new Hookable<KubbHooks>()
    const batches: Array<number> = []
    const endOrder: Array<string> = []
    hooks.hook('kubb:files:processing:start', ({ files }) => {
      batches.push(files.length)
    })
    hooks.hook('kubb:plugin:end', ({ plugin }) => {
      endOrder.push(plugin.name)
    })
    const names = Array.from({ length: pluginCount }, (_, i) => `plugin-${i}`)

    const { files } = await createKubb(
      makeConfig({ adapter: makeAdapter({ schemas: makeSchemas(schemaCount) }), plugins: names.map((name) => makeSchemaPlugin(name)) }),
      { hooks },
    ).generate()

    expect(batches).toStrictEqual([schemaCount * pluginCount])
    expect(endOrder).toStrictEqual(names)
    expect(files.map((file) => file.path).toSorted()).toStrictEqual(
      names.flatMap((name) => makeSchemas(schemaCount).map((schema) => `/gen/${name}/${schema.name}.ts`)).toSorted(),
    )
  })

  it('streams file-processing updates in generation order with a sequential counter and no source', async () => {
    const hooks = new Hookable<KubbHooks>()
    const updateRows: Array<{ path: string; processed: number; total: number; hasSource: boolean }> = []
    hooks.hook('kubb:files:processing:update', ({ files }) => {
      for (const row of files) {
        updateRows.push({ path: row.file.path, processed: row.processed, total: row.total, hasSource: 'source' in row })
      }
    })

    await createKubb(
      makeConfig({
        adapter: makeAdapter({ schemas: [ast.factory.createSchema({ name: 'Pet', type: 'string' })] }),
        plugins: [makeSchemaPlugin('plugin-one'), makeSchemaPlugin('plugin-two'), makeSchemaPlugin('plugin-three')],
      }),
      { hooks },
    ).generate()

    // Order matches the generated files, and the counter is a clean 1..N, regardless of the
    // order the concurrent write pass finished each file in. Buffering the source is what used to
    // hold the whole output tree in memory for the batch, so a row carries none.
    expect(updateRows).toStrictEqual([
      { path: '/gen/plugin-one/Pet.ts', processed: 1, total: 3, hasSource: false },
      { path: '/gen/plugin-two/Pet.ts', processed: 2, total: 3, hasSource: false },
      { path: '/gen/plugin-three/Pet.ts', processed: 3, total: 3, hasSource: false },
    ])
  })

  describe('per-node options and transform reuse', () => {
    it('rejects a single-file override output under a group, like the plugin output', async () => {
      const plugin = defineExtension({
        kind: 'plugin',
        meta: { name: 'override-group-plugin' },
        setup: () => ({
          options: {
            output: { path: 'types' },
            group: { type: 'tag' },
            override: [{ type: 'schemaName', pattern: 'A', options: { output: { path: 'admin.ts' } } }],
          },
        }),
      })()

      const { diagnostics } = await createKubb(makeConfig({ plugins: [plugin as unknown as Plugin] }), { hooks: new Hookable<KubbHooks>() }).generate({
        throwOnError: false,
      })

      expect(diagnostics.map((diagnostic) => diagnostic.code)).toContain(Diagnostics.code.invalidPluginOptions)
    })
  })
})

type ProjectBuild = {
  source?: string
  processOutput?: (context: { config: Config }) => Promise<Array<Diagnostic>>
  force?: boolean
  lockfile?: boolean
}

describe('Kubb#generate', () => {
  it('returns the sources of its own parse, not the last parse of a shared adapter', async () => {
    const adapter = {
      ...createMockedAdapter({ parse: async () => ({ node: ast.factory.createInput(), document: null, sources: ['/petStore.yaml'] }) }),
      sources: ['/other.yaml'],
    } as Adapter

    const { sources } = await createKubb(makeConfig({ adapter }), { hooks: new Hookable<KubbHooks>() }).generate()

    expect(sources).toStrictEqual(['/petStore.yaml'])
  })

  it('returns the document its parse read', async () => {
    const document = { openapi: '3.1.0', info: { title: 'Pet store', version: '1.0.0' }, paths: {} }
    const adapter = createMockedAdapter({ parse: async () => ({ node: ast.factory.createInput(), document, sources: [] }) })

    const output = await createKubb(makeConfig({ adapter }), { hooks: new Hookable<KubbHooks>() }).generate()

    expect(output.document).toBe(document)
  })

  const failingAdapter = (): Adapter =>
    createMockedAdapter({
      parse: async () => {
        throw new Error('boom')
      },
    })

  let hooks: Hookable<KubbHooks>
  afterEach(() => hooks?.removeAllHooks())

  it('turns a setup failure into an emitted diagnostic and a failed generation:end', async () => {
    hooks = new Hookable<KubbHooks>()
    const emitted: Array<string> = []
    let end: { status?: string; diagnostics?: Array<Diagnostic> } | undefined
    hooks.hook('kubb:diagnostic', ({ diagnostic }) => {
      emitted.push(diagnostic.code)
    })
    hooks.hook('kubb:generation:end', (ctx) => {
      end = ctx
    })

    const result = await createKubb(makeConfig({ plugins: [null as unknown as Plugin] }), { hooks }).generate({ throwOnError: false })

    expect(result.success).toBe(false)
    expect(emitted).toStrictEqual([Diagnostics.code.invalidPluginOptions])
    expect(end?.status).toBe('failed')
    expect(end?.diagnostics).toMatchObject([{ code: Diagnostics.code.invalidPluginOptions, message: 'plugins[0] is null, not a plugin.' }])
  })

  it('throws one AggregateError with a Diagnostics.Error per error diagnostic, after kubb:generation:end fired', async () => {
    hooks = new Hookable<KubbHooks>()
    let endStatus: string | undefined
    hooks.hook('kubb:generation:end', ({ status }) => {
      endStatus = status
    })

    const promise = createKubb(makeConfig({ adapter: failingAdapter() }), { hooks }).generate()

    await expect(promise).rejects.toMatchObject({
      name: 'AggregateError',
      message: 'Build failed with 1 error',
      errors: [{ name: 'DiagnosticError', diagnostic: { code: Diagnostics.code.adapterFailed, severity: 'error' } }],
    })
    expect(endStatus).toBe('failed')
  })

  it('throws the error of an output pass that failed', async () => {
    hooks = new Hookable<KubbHooks>()
    const diagnostic: Diagnostic = { code: Diagnostics.code.formatFailed, severity: 'error', message: 'formatter failed', location: { kind: 'config' } }

    const promise = createKubb(makeConfig({ root: tempRoot(), output: { path: './gen', write: true } }), { hooks }).generate({
      processOutput: async () => [diagnostic],
    })

    await expect(promise).rejects.toMatchObject({ errors: [{ message: 'formatter failed', diagnostic }] })
  })

  it('throws for an invalid config', async () => {
    hooks = new Hookable<KubbHooks>()
    const config = makeConfig({ output: { path: undefined } as unknown as Config['output'] })

    await expect(createKubb(config, { hooks }).generate()).rejects.toMatchObject({ errors: [{ diagnostic: { code: 'KUBB_INVALID_CONFIG' } }] })
  })

  it('reports failure and ends failed when processOutput returns an error', async () => {
    hooks = new Hookable<KubbHooks>()
    const diagnostic: Diagnostic = { code: Diagnostics.code.formatFailed, severity: 'error', message: 'formatter failed', location: { kind: 'config' } }
    let endStatus: string | undefined
    hooks.hook('kubb:generation:end', ({ status }) => {
      endStatus = status
    })
    let summary: unknown
    hooks.hook('kubb:generation:summary', (ctx) => {
      // Emitted after `kubb:generation:end`.
      if (endStatus) summary = ctx
    })

    const result = await createKubb(makeConfig({ root: tempRoot(), output: { path: './gen', write: true } }), { hooks }).generate({
      processOutput: async () => [diagnostic],
      throwOnError: false,
    })

    expect(result.success).toBe(false)
    expect(result.diagnostics).toContain(diagnostic)
    expect(endStatus).toBe('failed')
    expect(summary).toStrictEqual({ duration: expect.any(Number), fileCount: 0, failedPlugins: 0, status: 'failed', errors: 1, warnings: 0 })
  })

  it('skips processOutput when output.write is false', async () => {
    hooks = new Hookable<KubbHooks>()
    const formatStarted = vi.fn()
    hooks.hook('kubb:format:start', formatStarted)
    const processOutput = vi.fn(async () => [])

    const result = await createKubb(makeConfig({ root: tempRoot(), output: { path: './gen', write: false, format: 'prettier' } }), { hooks }).generate({
      processOutput,
    })

    expect(result.success).toBe(true)
    expect(processOutput).not.toHaveBeenCalled()
    expect(formatStarted).not.toHaveBeenCalled()
    expect(result.diagnostics).toMatchObject([
      { code: 'KUBB_OUTPUT_PASSES_SKIPPED', severity: 'warning', message: 'Skipped output.format because `output.write` is `false`, so no file is on disk.' },
    ])
  })

  it('runs processOutput when the output is written', async () => {
    hooks = new Hookable<KubbHooks>()
    const processOutput = vi.fn(async () => [])

    const result = await createKubb(makeConfig({ root: tempRoot(), output: { path: './gen', write: true, format: 'prettier' } }), { hooks }).generate({
      processOutput,
    })

    expect(result.success).toBe(true)
    expect(processOutput).toHaveBeenCalledTimes(1)
    expect(result.diagnostics.filter((diagnostic) => 'code' in diagnostic && diagnostic.code === 'KUBB_OUTPUT_PASSES_SKIPPED')).toStrictEqual([])
  })

  it.each([
    ['a missing output.path', { path: undefined }, '`output.path` is required'],
    ['an unknown output.format tool', { path: './gen', format: 'prettierr' }, '`output.format` is "prettierr", which is not a known tool'],
    ['an unknown output.lint tool', { path: './gen', lint: 'eslintt' }, '`output.lint` is "eslintt", which is not a known tool'],
  ])('fails with a config diagnostic for %s', async (_name, output, message) => {
    hooks = new Hookable<KubbHooks>()
    const processOutput = vi.fn(async () => [])
    const started = vi.fn()
    hooks.hook('kubb:generation:start', started)
    // A JavaScript config can hold values the types reject.
    const config = makeConfig({ root: tempRoot(), output: output as unknown as Config['output'] })

    const result = await createKubb(config, { hooks }).generate({ processOutput, throwOnError: false })

    expect(result.success).toBe(false)
    expect(processOutput).not.toHaveBeenCalled()
    // Its listeners read `output.path`, so an invalid config never reaches them.
    expect(started).not.toHaveBeenCalled()
    expect(result.diagnostics).toMatchObject([
      { code: 'KUBB_INVALID_CONFIG', severity: 'error', location: { kind: 'config' }, message: expect.stringContaining(message) },
    ])
  })

  it('treats null as off for output.format and output.lint', async () => {
    hooks = new Hookable<KubbHooks>()
    const output = { path: './gen', format: null, lint: null } as unknown as Config['output']

    const result = await createKubb(makeConfig({ root: tempRoot(), output }), { hooks }).generate({ processOutput: async () => [] })

    expect(result.success).toBe(true)
  })

  it('does not warn about skipped output passes when the code is ignored', async () => {
    hooks = new Hookable<KubbHooks>()
    const config = makeConfig({
      root: tempRoot(),
      output: { path: './gen', format: 'prettier' },
      diagnostics: { ignore: ['KUBB_OUTPUT_PASSES_SKIPPED'] },
    })

    const result = await createKubb(config, { hooks }).generate()

    expect(result.diagnostics).toStrictEqual([])
  })

  it('reports an adapter crash as KUBB_ADAPTER_FAILED and stops without running processOutput', async () => {
    hooks = new Hookable<KubbHooks>()
    const messages: Array<string> = []
    hooks.hook('kubb:diagnostic', ({ diagnostic }) => {
      messages.push(`${diagnostic.code} ${diagnostic.message}`)
    })
    let ranProcessOutput = false

    const result = await createKubb(makeConfig({ adapter: failingAdapter() }), { hooks }).generate({
      processOutput: async () => {
        ranProcessOutput = true
        return []
      },
      throwOnError: false,
    })

    expect(result.success).toBe(false)
    expect(messages).toStrictEqual(['KUBB_ADAPTER_FAILED adapter "oas" crashed: boom'])
    expect(ranProcessOutput).toBe(false)
  })

  /**
   * A throwaway project with one generated file, so the lockfile tests can regenerate it with a
   * different source or a different output pass without repeating the setup.
   */
  const createProject = ({ format = 'oxfmt' as Config['output']['format'], postGenerate = [] as Array<string> } = {}) => {
    const root = tempRoot()
    // The installed package versions are part of what a build reads.
    fs.writeFileSync(path.join(root, 'package.json'), '{}')

    const filePath = path.join(root, 'gen', 'world.ts')

    const config = (source = `export const hello = 'world'`) => {
      const plugin = defineExtension({
        kind: 'plugin',
        meta: { name: 'plugin' },
        setup: () => ({ files: [makeFile(filePath, source)] }),
      })()

      // Without an adapter: the mocked one does not list the files it read, so its inputs are never recorded.
      return makeConfig({ root, output: { path: './gen', write: true, format, postGenerate }, adapter: undefined, plugins: [plugin] })
    }
    const generate = ({ source, processOutput = async () => [], force, lockfile }: ProjectBuild = {}) =>
      createKubb(config(source), { hooks: new Hookable<KubbHooks>() }).generate({ processOutput, force, lockfile, throwOnError: false })

    return {
      filePath,
      config,
      generate,
      read: () => fs.readFileSync(filePath, { encoding: 'utf-8' }),
      mtime: () => fs.statSync(filePath).mtimeMs,
      hasLockfile: () => fs.existsSync(path.join(root, 'kubb-lock.json')),
    }
  }

  it('does not rewrite the output on a rebuild after the formatter reflowed it', async () => {
    const project = createProject()

    // Stands in for the formatter: reflows what Kubb wrote, exactly as prettier or biome would on a
    // config that disagrees with Kubb's style, and like them leaves an already-formatted file alone.
    const formatted = 'export const hello = "world";\n'
    const processOutput = async () => {
      if (project.read() !== formatted) fs.writeFileSync(project.filePath, formatted, { encoding: 'utf-8' })
      return []
    }

    await project.generate({ processOutput })
    const afterFirst = project.mtime()

    // Long enough that a rewrite would move mtime, which is what the issue reports watchers seeing.
    await delay(10)
    vi.mocked(write).mockClear()
    await project.generate({ processOutput })

    // The lockfile is written through the same function, so scope this to the generated file.
    expect(vi.mocked(write)).not.toHaveBeenCalledWith(project.filePath, expect.anything(), expect.anything())
    expect(project.mtime()).toBe(afterFirst)
    expect(project.read()).toBe(formatted)
  })

  it('turns the formatter and linter off for a rebuild that left every file as it was', async () => {
    const project = createProject()
    const formatted = 'export const hello = "world";\n'
    const formats: Array<Config['output']['format']> = []
    const processOutput: ProjectBuild['processOutput'] = async ({ config }) => {
      formats.push(config.output.format)
      fs.writeFileSync(project.filePath, formatted, { encoding: 'utf-8' })
      return []
    }

    await project.generate({ processOutput })
    await project.generate({ processOutput })
    await project.generate({ processOutput, force: true })
    await project.generate({ processOutput, source: `export const hello = 'there'` })

    expect(formats).toStrictEqual(['oxfmt', false, 'oxfmt', 'oxfmt'])
  })

  it.each<[string, (project: ReturnType<typeof createProject>) => void, Parameters<typeof createProject>[0], boolean]>([
    ['nothing changed', () => {}, { format: false }, true],
    ['a generated file was edited', (project) => fs.writeFileSync(project.filePath, 'export {}\n'), { format: false }, false],
    ['output.postGenerate is set', () => {}, { format: false, postGenerate: ['echo done'] }, false],
  ])('reports a generated project as up to date when %s: %s', async (_name, change, options, expected) => {
    const project = createProject(options)
    await project.generate()
    change(project)

    expect(await Kubb.isUpToDate(project.config())).toBe(expected)
  })

  it('records the inputs under the output path of a config without a name', async () => {
    const project = createProject({ format: false })
    await project.generate()

    const lockfile = JSON.parse(fs.readFileSync(path.join(path.dirname(path.dirname(project.filePath)), 'kubb-lock.json'), 'utf8')) as {
      inputs: Record<string, unknown>
    }

    expect(Object.keys(lockfile.inputs)).toStrictEqual(['gen'])
  })

  it('records no inputs for an adapter that does not list the files it read', async () => {
    const root = tempRoot()
    fs.writeFileSync(path.join(root, 'package.json'), '{}')
    const config = makeConfig({ root, input: './openapi.yaml', output: { path: './gen', write: true }, adapter: createMockedAdapter(), plugins: [] })

    await createKubb(config, { hooks: new Hookable<KubbHooks>() }).generate()

    expect(JSON.parse(fs.readFileSync(path.join(root, 'kubb-lock.json'), 'utf8'))).toStrictEqual({ lockfileVersion: 1, files: {} })
    expect(await Kubb.isUpToDate(config)).toBe(false)
  })

  it('generates without writing kubb-lock.json when lockfile is false', async () => {
    const project = createProject()

    await project.generate({ lockfile: false })

    expect(project.read()).toBe(`export const hello = 'world'\n`)
    expect(project.hasLockfile()).toBe(false)
  })

  it('leaves an existing kubb-lock.json unread and as it was when lockfile is false', async () => {
    const project = createProject()
    const lockfilePath = path.join(path.dirname(path.dirname(project.filePath)), 'kubb-lock.json')
    const formats: Array<Config['output']['format']> = []
    const processOutput: ProjectBuild['processOutput'] = async ({ config }) => {
      formats.push(config.output.format)
      return []
    }
    await project.generate({ processOutput })
    const recorded = fs.readFileSync(lockfilePath, 'utf8')

    await project.generate({ processOutput, lockfile: false })

    // Read, the lockfile would have turned the formatter off for this unchanged rebuild.
    expect(formats).toStrictEqual(['oxfmt', 'oxfmt'])
    expect(fs.readFileSync(lockfilePath, 'utf8')).toBe(recorded)
  })

  it('reports a project that was never generated as not up to date', async () => {
    expect(await Kubb.isUpToDate(createProject({ format: false }).config())).toBe(false)
  })

  it('rewrites the output when the generated source actually changed', async () => {
    const project = createProject()
    await project.generate()

    await project.generate({ source: `export const hello = 'moon'` })

    expect(project.read()).toBe(`export const hello = 'moon'\n`)
  })

  it('writes no lockfile when an output pass failed', async () => {
    const project = createProject()

    await project.generate({
      processOutput: async () => [{ code: Diagnostics.code.formatFailed, severity: 'error', message: 'formatter failed', location: { kind: 'config' } }],
    })

    expect(project.hasLockfile()).toBe(false)
  })

  it('writes the lockfile when nothing runs over the output', async () => {
    const project = createProject({ format: false })

    await project.generate()

    expect(project.hasLockfile()).toBe(true)
  })
})

describe('Kubb.generate', () => {
  it('builds again from the same instance after a build released its driver', async () => {
    const kubb = createKubb(makeConfig({ adapter: makeAdapter({ schemas: makeSchemas(2) }), plugins: [makeSchemaPlugin('types')] }))

    const first = await kubb.generate()
    const second = await kubb.generate()

    expect(second.files.map((file) => file.path)).toStrictEqual(first.files.map((file) => file.path))
    expect(second.files).toHaveLength(2)
  })

  it("yields a config's result before it builds the next config", async () => {
    const parse = vi.fn(async () => ({ node: ast.factory.createInput(), document: null }))
    const later = makeConfig({ adapter: createMockedAdapter({ parse }) })

    const results = Kubb.generate([makeConfig(), later])
    await results.next()

    expect(parse).not.toHaveBeenCalled()
    await results.return()
  })

  it('generates the configs after one that fails, and marks only that one failed', async () => {
    const config = (parse?: () => Promise<never>) =>
      ({
        root: '/project',
        input: './spec.json',
        output: { path: './gen', write: false },
        adapter: createMockedAdapter({ parse }),
      }) satisfies UserConfig
    const broken = config(async () => {
      throw new Error('Cannot read the spec')
    })

    const results = await Array.fromAsync(Kubb.generate([broken, config()]))

    expect(results.map((result) => result.success)).toStrictEqual([false, true])
    expect(results.map((result) => result.kubb.config.adapter)).toStrictEqual([broken.adapter, expect.anything()])
  })

  it('reports KUBB_INVALID_CONFIG for a shared config without output', async () => {
    // A JavaScript config can leave out `output` without a type error.
    const config = {
      root: '/project',
      input: './spec.json',
      shared: { path: './gen/common' },
      adapter: createMockedAdapter(),
    } as unknown as UserConfig

    const [result] = await Array.fromAsync(Kubb.generate([config]))

    expect(result?.diagnostics).toMatchObject([{ code: 'KUBB_INVALID_CONFIG' }])
  })
})

describe('Kubb.generate events', () => {
  const twoPlugins = (overrides: Partial<Config> = {}) =>
    makeConfig({ root: '/', adapter: makeAdapter({ schemas: makeSchemas(2) }), plugins: [makeSchemaPlugin('types'), makeSchemaPlugin('zod')], ...overrides })

  async function readAll(configs: Array<UserConfig>): Promise<Array<KubbEvent>> {
    const run = Kubb.generate(configs)
    const reading = Array.fromAsync(run.events)
    await Array.fromAsync(run)

    return reading
  }

  it('sends the steps, the plugins, and the result of a build in order', async () => {
    const events = await readAll([twoPlugins({ name: 'pets', output: { path: './gen', write: false, format: false, lint: false } })])

    expect(events.map(({ type, data }) => [type, 'step' in data ? data.step : undefined, 'name' in data ? data.name : undefined])).toStrictEqual([
      ['kubb:start', undefined, 'pets'],
      ['kubb:step:end', 'parse', undefined],
      ['kubb:action:start', 'plugins', 'types'],
      ['kubb:action:start', 'plugins', 'zod'],
      ['kubb:step:progress', 'plugins', undefined],
      ['kubb:step:progress', 'plugins', undefined],
      ['kubb:action:end', 'plugins', 'types'],
      ['kubb:action:end', 'plugins', 'zod'],
      ['kubb:step:start', 'files', undefined],
      ['kubb:step:progress', 'files', undefined],
      ['kubb:step:progress', 'files', undefined],
      ['kubb:step:progress', 'files', undefined],
      ['kubb:step:progress', 'files', undefined],
      ['kubb:step:end', 'files', undefined],
      ['kubb:step:end', 'plugins', undefined],
      ['kubb:result', undefined, undefined],
    ])
    expect(events[0]?.data).toMatchObject({ command: 'generate', plugins: 2, capabilities: [], protocol: 1 })
    expect(events.map(({ seq }) => seq)).toStrictEqual(events.map((_, index) => index))
    expect(new Set(events.map(({ run }) => run.id)).size).toBe(1)
  })

  it.each([
    { input: './petStore.yaml', sent: './petStore.yaml' },
    { input: path.resolve('/srv/app/specs/petStore.yaml'), sent: path.join('specs', 'petStore.yaml') },
    { input: 'https://example.com/openapi.json?token=secret', sent: 'https://example.com/openapi.json' },
  ])('sends the input $input relative to the root and without a query, which can hold a token', async ({ input, sent }) => {
    const events = await readAll([makeConfig({ root: path.resolve('/srv/app'), input })])

    expect(ofType({ events, type: 'kubb:step:end' })[0]?.data).toMatchObject({ step: 'parse', input: sent })
  })

  it('sends one start and one result per config, in one run', async () => {
    const events = await readAll([twoPlugins({ name: 'one' }), twoPlugins({ name: 'two' })])
    const ends = events.filter(({ type }) => type === 'kubb:start' || type === 'kubb:result')

    expect(ends.map(({ type }) => type)).toStrictEqual(['kubb:start', 'kubb:result', 'kubb:start', 'kubb:result'])
    expect(new Set(events.map(({ run }) => run.id)).size).toBe(1)
  })

  it('counts every node of a small spec, and at most 100 of a large one', async () => {
    const nodesOf = async (count: number) => {
      const events = await readAll([makeConfig({ adapter: makeAdapter({ schemas: makeSchemas(count) }), plugins: [makeSchemaPlugin('types', () => {})] })])

      return ofType({ events, type: 'kubb:step:progress' }).flatMap(({ data }) => data.nodes ?? [])
    }
    const large = await nodesOf(1_234)

    expect(await nodesOf(3)).toStrictEqual([
      { completed: 1, total: 3 },
      { completed: 2, total: 3 },
      { completed: 3, total: 3 },
    ])
    expect(large.length).toBeLessThanOrEqual(100)
    expect(large.at(-1)).toStrictEqual({ completed: 1_234, total: 1_234 })
  })

  it('finishes a build of more events than the queue holds when nobody reads them', async () => {
    const run = Kubb.generate([makeConfig({ adapter: makeAdapter({ schemas: makeSchemas(1_500) }), plugins: [makeSchemaPlugin('types')] })])
    const [result] = await Array.fromAsync(run)
    const kept = await Array.fromAsync(run.events)

    expect(result?.success).toBe(true)
    expect(kept.length).toBeLessThanOrEqual(1_024)
    expect(kept.at(-1)?.type).toBe('kubb:result')
  })

  it('finishes a build whose reader throws or never reads again', async () => {
    const run = Kubb.generate([twoPlugins()])
    const reading = (async () => {
      for await (const event of run.events) throw new Error(`Cannot send ${event.type}`)
    })()
    const [results] = await Promise.all([Array.fromAsync(run), expect(reading).rejects.toThrow('Cannot send kubb:start')])

    const stalled = Kubb.generate([twoPlugins()])
    const [stalledResults] = await Promise.all([Array.fromAsync(stalled), stalled.events[Symbol.asyncIterator]().next()])

    expect([...results, ...stalledResults].map(({ success }) => success)).toStrictEqual([true, true])
  })

  it('gives the event loop a turn after each plugin and each batch of files', async () => {
    const run = Kubb.generate([twoPlugins()])
    const read: Array<string> = []
    const reading = (async () => {
      for await (const { type } of run.events) {
        read.push(type)
        await new Promise((resolve) => setImmediate(resolve))
      }
    })()
    const readBefore: Array<number> = []
    for await (const _result of run) readBefore.push(read.length)
    await reading

    // A build that never yields would leave the reader at its first event.
    expect(readBefore[0]).toBeGreaterThan(5)
  })

  it('stops the build when the run is canceled, and ends its events', async () => {
    const reason = new Error('Stopped by the user')
    const visited: Array<string | null | undefined> = []
    const run = Kubb.generate([
      makeConfig({
        adapter: makeAdapter({ schemas: makeSchemas(5) }),
        plugins: [
          makeSchemaPlugin('types', ({ name }) => {
            visited.push(name)
            run.cancel(reason)
          }),
        ],
      }),
      twoPlugins(),
    ])
    const reading = Array.fromAsync(run.events)

    await expect(Array.fromAsync(run)).rejects.toBe(reason)
    expect(visited).toStrictEqual(['Schema0'])
    expect((await reading).filter(({ type }) => type === 'kubb:start')).toHaveLength(1)
  })

  it('writes into the run it is given and leaves that run open for its host', async () => {
    const run = createRun({ id: 'run-1' })
    run.emit({ type: 'kubb:message', data: { level: 'info', message: 'before' } })
    await Array.fromAsync(Kubb.generate([twoPlugins()], { run }))
    run.emit({ type: 'kubb:message', data: { level: 'info', message: 'after' } })
    run.close()
    const events = await Array.fromAsync(run.events)

    expect(events.map(({ type }) => type).filter((type) => type !== 'kubb:step:progress')).toStrictEqual([
      'kubb:message',
      'kubb:start',
      'kubb:step:end',
      'kubb:action:start',
      'kubb:action:start',
      'kubb:action:end',
      'kubb:action:end',
      'kubb:step:start',
      'kubb:step:end',
      'kubb:step:end',
      'kubb:result',
      'kubb:message',
    ])
    expect(events.every((event) => event.run.id === 'run-1')).toBe(true)
  })

  it('sends where a diagnostic sits in the spec, and nothing for a spec outside the root', async () => {
    const root = tempRoot()
    fs.mkdirSync(path.join(root, 'app', 'specs'), { recursive: true })
    fs.writeFileSync(path.join(root, 'app', 'specs', 'openapi.yaml'), 'openapi: 3.1.0\ncomponents:\n  Pet: {}\n')
    fs.writeFileSync(path.join(root, 'outside.yaml'), 'Pet: {}\n')
    const adapter: Adapter = {
      ...createMockedAdapter({
        async parse() {
          Diagnostics.report({
            code: Diagnostics.code.refNotFound,
            severity: 'warning',
            message: 'missing',
            location: { kind: 'schema', pointer: '#/components/Pet' },
          })
          return { node: ast.factory.createInput(), document: null }
        },
      }),
      // Places the pointer at the first occurrence of its last token in the source.
      locate(source, location) {
        const start = source.indexOf(('pointer' in location ? location.pointer : '').split('/').at(-1)!)
        return start === -1 ? undefined : { start, end: start + 3 }
      },
    }
    const diagnosticFor = async (input: string) => {
      const events = await readAll([makeConfig({ root: path.join(root, 'app'), input, adapter })])

      return ofType({ events, type: 'kubb:diagnostic' }).find(({ data }) => data.message === 'missing')?.data
    }

    expect((await diagnosticFor('./specs/openapi.yaml'))?.position).toStrictEqual({ file: 'specs/openapi.yaml', line: 3, column: 3 })
    expect(await diagnosticFor('../outside.yaml')).toStrictEqual({
      code: 'KUBB_REF_NOT_FOUND',
      severity: 'warning',
      message: 'missing',
      location: { kind: 'schema', pointer: '#/components/Pet' },
      docsUrl: Diagnostics.docsUrl('KUBB_REF_NOT_FOUND'),
    })
  })
})
