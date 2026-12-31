import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { ast, type OperationNode, type SchemaNode } from '@kubb/ast'
import { afterEach, describe, expect, it, test, vi } from 'vitest'
import { createMockedAdapter } from '../testing.ts'
import { createKubb, type GenerateOptions, type GenerateResult } from './kubb.ts'
import { type Diagnostic, Diagnostics } from '../diagnostics/diagnostics.ts'
import { defineExtension } from '../plugin/extension.ts'
import type { Config, UserConfig } from '../config/config.ts'
import type { Adapter } from '../plugin/adapter.ts'
import type { Filter, Plugin } from '../plugin/plugin.ts'
import type { KubbEvent, KubbEventPayloads, KubbEventType } from '../run/events.ts'
import { createRun, getEventSource } from '../run/create-run.ts'
import { runOutputPasses } from '../output/run-output-passes.ts'

// The real passes still run, and a test can stand in for them or check that the build skipped them.
vi.mock('../output/run-output-passes.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../output/run-output-passes.ts')>()
  return { ...actual, runOutputPasses: vi.fn(actual.runOutputPasses) }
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
 * A plugin whose template emits one file per schema node, under `/gen/<plugin>/`.
 */
function makeSchemaPlugin(name: string, onSchema?: (node: SchemaNode) => void): Plugin {
  return defineExtension({
    kind: 'plugin',
    meta: { name },
    setup: () => ({
      templates: [
        {
          kind: 'Schema',
          render(node) {
            onSchema?.(node)
            return [makeFile(`/gen/${name}/${node.name}.ts`, `export const ${name.replaceAll('-', '_')} = null`)]
          },
        },
      ],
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

/**
 * Builds one config and returns the result with the events it sent.
 */
async function build(config: Config, options: GenerateOptions = {}): Promise<{ result: GenerateResult; events: Array<KubbEvent> }> {
  const run = createRun()
  const result = await createKubb(config, { run }).generate({ throwOnError: false, ...options })
  run.close()

  return { result, events: await Array.fromAsync(run.events) }
}

describe('createKubb', () => {
  const file = makeFile('hello/world.json', `{ "hello": "world" }`)
  const plugin = defineExtension({
    kind: 'plugin',
    meta: { name: 'plugin' },
    setup: () => ({ files: [file] }),
  })()

  const config = makeConfig({ output: { path: './gen', clean: true }, plugins: [plugin] as unknown as Array<Plugin> })

  test('calls a listener added with kubb.on, and not after it is removed', async () => {
    const kubb = createKubb(config)
    const listener = vi.fn()
    const remove = kubb.on('kubb:plugins:done', listener)

    await kubb.generate()
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener.mock.calls[0]![0].files.length).toBeGreaterThan(0)

    remove()
    await kubb.generate()
    expect(listener).toHaveBeenCalledTimes(1)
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

    const { files, diagnostics } = await createKubb(makeConfig({ plugins: [injector] as unknown as Array<Plugin> })).generate({ throwOnError: false })

    expect(
      files
        .filter((generated) => generated.path.startsWith('/gen/'))
        .map((generated) => ({ path: generated.path, imports: generated.imports, code: generated.sources[0]?.nodes })),
    ).toEqual([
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

    const { diagnostics } = await createKubb(makeConfig({ adapter: { ...createMockedAdapter(), settle } })).generate({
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
    const injectorConfig = makeConfig({ plugins: [injector] as unknown as Array<Plugin> })

    const { result, events } = await build({ ...injectorConfig, adapter: { ...injectorConfig.adapter!, settle: async () => crash() } })

    expect(ofType({ events, type: 'kubb:step:done' }).map(({ data }) => data.step)).toStrictEqual(['parse', 'plugins', 'files'])
    expect(
      result.diagnostics
        .filter(({ severity }) => severity === 'error')
        .map(({ code }) => code)
        .toSorted(),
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
      signal: controller.signal,
    }).generate()

    await parseStarted
    controller.abort(new Error('Canceled'))

    await expect(promise).rejects.toThrow('Canceled')
  })

  // A nonexistent temp dir as root, so a regression in the guard can only touch a throwaway path.
  test('output.clean raises a KUBB_CLEAN_ROOT diagnostic when the output is the project root', async () => {
    const root = path.join(os.tmpdir(), 'kubb-clean-guard')
    const kubb = createKubb(makeConfig({ ...config, root, output: { path: '.', clean: true } }))

    await expect(kubb.generate()).rejects.toMatchObject({
      errors: [{ name: 'DiagnosticError', diagnostic: { code: Diagnostics.code.cleanRoot, severity: 'error', location: { kind: 'config' } } }],
    })
  })

  it('raises a KUBB_INCOMPATIBLE_EXTENSION diagnostic when a plugin requires a newer Kubb', async () => {
    const future = defineExtension({ kind: 'plugin', meta: { name: 'plugin-future', compatibility: { kubb: '>=99' } } })()
    const kubb = createKubb(makeConfig({ ...config, plugins: [future] }))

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

    const { diagnostics } = await createKubb(makeConfig({ ...config, plugins: [filtered] })).generate({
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

    const { diagnostics } = await createKubb(makeConfig({ ...config, plugins: [filtered] })).generate({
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

  it('fails the run when setup requires a plugin the config lacks, naming the plugin that needs it', async () => {
    const dependent = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-dependent' },
      setup(_options, ctx) {
        ctx.requirePlugin('plugin-missing')
      },
    })()

    const { diagnostics } = await createKubb(makeConfig({ ...config, plugins: [dependent] })).generate({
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

    const [first] = await Array.fromAsync(createKubb([shared, shared]).generate())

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

    const result = await createKubb(makeConfig({ ...config, root, adapter: failingAdapter, output: { path: './gen', clean: true, write: true } })).generate({
      throwOnError: false,
    })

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

    const { diagnostics } = await createKubb(makeConfig({ ...config, plugins: [errorPlugin] })).generate({
      throwOnError: false,
    })

    const problems = diagnostics.filter(Diagnostics.isProblem)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatchObject({ plugin: 'errorPlugin', severity: 'error' })
    expect(`${problems[0]?.message} ${problems[0]?.cause?.message ?? ''}`).toContain('Installation failed')
    expect(Diagnostics.failedPlugins(diagnostics)).toStrictEqual(['errorPlugin'])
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

    const result = await createKubb(makeConfig({ ...config, plugins: [plugin, throwing] as unknown as Array<Plugin> })).generate({ throwOnError: false })

    expect(result.success).toBe(false)
    expect(result.diagnostics.filter(Diagnostics.isProblem).filter((diagnostic) => diagnostic.severity === 'error')).toStrictEqual([
      expect.objectContaining({ code: Diagnostics.code.pluginFailed, plugin: 'plugin-throwing', message: expect.stringContaining('finalize crashed') }),
    ])
    expect(result.files.filter((generated) => generated.text !== undefined).map((generated) => generated.path)).toContainEqual(
      expect.stringMatching(/hello\/world\.json$/),
    )
  })

  it('keeps no file text in the result when it writes to disk', async () => {
    const root = tempRoot()
    const filePath = path.join(root, 'gen/pet.ts')
    const writing = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-writing' },
      setup: () => ({ files: [makeFile(filePath, 'export const pet = 1')] }),
    })()

    const result = await createKubb(makeConfig({ root, output: { path: './gen', write: true }, plugins: [writing] as unknown as Array<Plugin> })).generate()

    expect(fs.readFileSync(filePath, 'utf8')).toBe('export const pet = 1\n')
    expect(result.files.map((generated) => Object.hasOwn(generated, 'text'))).toStrictEqual([false])
  })

  it('reports the written files in generation order with a counter that only goes up', async () => {
    const { events } = await build(
      makeConfig({
        root: '/',
        adapter: makeAdapter({ schemas: [ast.factory.createSchema({ name: 'Pet', type: 'string' })] }),
        plugins: [makeSchemaPlugin('plugin-one'), makeSchemaPlugin('plugin-two'), makeSchemaPlugin('plugin-three')],
      }),
    )

    // The files finish in whatever order they parse, so a reader gets them sorted back.
    const progress = ofType({ events, type: 'kubb:step:progress' }).filter(({ data }) => data.step === 'files')
    expect(progress.flatMap(({ data }) => data.items ?? [])).toStrictEqual(['gen/plugin-one/Pet.ts', 'gen/plugin-two/Pet.ts', 'gen/plugin-three/Pet.ts'])
    expect(progress.map(({ data }) => data.completed)).toStrictEqual(progress.map(({ data }) => data.completed).toSorted((a = 0, b = 0) => a - b))
    expect(progress.at(-1)?.data).toMatchObject({ completed: 3, total: 3 })
  })

  describe('per-node options and transform reuse', () => {
    it('rejects a single-file override output under a group, like the plugin output', async () => {
      const overridePlugin = defineExtension({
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

      const { diagnostics } = await createKubb(makeConfig({ plugins: [overridePlugin] })).generate({
        throwOnError: false,
      })

      expect(diagnostics.map((diagnostic) => diagnostic.code)).toContain(Diagnostics.code.invalidPluginOptions)
    })
  })
})

describe('Kubb#generate', () => {
  it('returns the document and the sources of its own parse, not the last parse of a shared adapter', async () => {
    const document = { openapi: '3.1.0', info: { title: 'Pet store', version: '1.0.0' }, paths: {} }
    const adapter = {
      ...createMockedAdapter({ parse: async () => ({ node: ast.factory.createInput(), document, sources: ['/petStore.yaml'] }) }),
      sources: ['/other.yaml'],
    } as Adapter

    const output = await createKubb(makeConfig({ adapter })).generate()

    expect(output.document).toBe(document)
    expect(output.sources).toStrictEqual(['/petStore.yaml'])
  })

  const failingAdapter = (): Adapter =>
    createMockedAdapter({
      parse: async () => {
        throw new Error('boom')
      },
    })

  it('turns a setup failure into a kubb:diagnostic and a failed kubb:run:done', async () => {
    const { result, events } = await build(makeConfig({ plugins: [null as unknown as Plugin] }))

    expect(result.success).toBe(false)
    expect(result.diagnostics).toMatchObject([{ code: Diagnostics.code.invalidPluginOptions, message: 'plugins[0] is null, not a plugin.' }])
    expect(ofType({ events, type: 'kubb:diagnostic' }).map(({ data }) => data.code)).toStrictEqual([Diagnostics.code.invalidPluginOptions])
    expect(events.at(-1)).toMatchObject({ type: 'kubb:run:done', data: { status: 'failed', errors: 1 } })
  })

  it('returns a failed result for a shared option without a path', async () => {
    const result = await createKubb(makeConfig({ shared: {} as Config['shared'] })).generate({ throwOnError: false })

    expect(result.success).toBe(false)
    expect(result.diagnostics.some(({ severity }) => severity === 'error')).toBe(true)
  })

  it('throws one AggregateError with a Diagnostics.Error per error diagnostic, after it sent kubb:run:done', async () => {
    const run = createRun()

    const promise = createKubb(makeConfig({ adapter: failingAdapter() }), { run }).generate()

    await expect(promise).rejects.toMatchObject({
      name: 'AggregateError',
      message: 'Build failed with 1 error',
      errors: [{ name: 'DiagnosticError', diagnostic: { code: Diagnostics.code.adapterFailed, severity: 'error' } }],
    })
    run.close()
    expect((await Array.fromAsync(run.events)).at(-1)).toMatchObject({ type: 'kubb:run:done', data: { status: 'failed' } })
  })

  it('reports failure and ends failed when the output passes return an error', async () => {
    const diagnostic: Diagnostic = { code: Diagnostics.code.formatFailed, severity: 'error', message: 'formatter failed', location: { kind: 'config' } }
    vi.mocked(runOutputPasses).mockResolvedValueOnce([diagnostic])

    const { result, events } = await build(makeConfig({ root: tempRoot(), output: { path: './gen', write: true } }))

    expect(result.success).toBe(false)
    expect(result.diagnostics).toContain(diagnostic)
    const end = events.at(-1)
    expect(end).toMatchObject({
      type: 'kubb:run:done',
      data: { duration: expect.any(Number), fileCount: 0, status: 'failed', errors: 1, warnings: 0 },
    })
    expect(end?.type === 'kubb:run:done' && getEventSource(end)?.diagnostics).toStrictEqual(result.diagnostics)
  })

  it('skips the output passes when output.write is false', async () => {
    vi.mocked(runOutputPasses).mockClear()

    const { result, events } = await build(makeConfig({ root: tempRoot(), output: { path: './gen', write: false, format: 'prettier' } }))

    expect(result.success).toBe(true)
    expect(runOutputPasses).not.toHaveBeenCalled()
    expect(ofType({ events, type: 'kubb:step:start' })).toStrictEqual([])
    expect(result.diagnostics).toMatchObject([
      { code: 'KUBB_OUTPUT_PASSES_SKIPPED', severity: 'warning', message: 'Skipped output.format because `output.write` is `false`, so no file is on disk.' },
    ])
  })

  it.each([
    ['a missing output.path', { path: undefined }, '`output.path` is required'],
    ['an unknown output.format tool', { path: './gen', format: 'prettierr' }, '`output.format` is "prettierr", which is not a known tool'],
  ])('fails with a config diagnostic for %s', async (_name, output, message) => {
    vi.mocked(runOutputPasses).mockClear()
    // A JavaScript config can hold values the types reject.
    const config = makeConfig({ root: tempRoot(), output: output as unknown as Config['output'] })

    const { result, events } = await build(config)

    expect(result.success).toBe(false)
    expect(runOutputPasses).not.toHaveBeenCalled()
    // A reader of `kubb:run:start` takes `output.path` from its config, so an invalid config never sends one.
    expect(events.map(({ type }) => type)).toStrictEqual(['kubb:diagnostic'])
    expect(result.diagnostics).toMatchObject([
      { code: 'KUBB_INVALID_CONFIG', severity: 'error', location: { kind: 'config' }, message: expect.stringContaining(message) },
    ])
  })

  it.each(['security', 'parsers', 'storage'])('fails for the removed option %s, unless it is undefined', async (option) => {
    const generate = (value: unknown) => createKubb({ ...makeConfig({ root: tempRoot() }), [option]: value }).generate({ throwOnError: false })

    expect((await generate({})).diagnostics).toMatchObject([
      { code: 'KUBB_INVALID_CONFIG', severity: 'error', message: `\`${option}\` is not an option in Kubb 6.`, help: expect.stringContaining('Remove it') },
    ])
    expect((await generate(undefined)).success).toBe(true)
  })

  it('does not warn about skipped output passes when the code is ignored', async () => {
    const config = makeConfig({
      root: tempRoot(),
      output: { path: './gen', format: 'prettier' },
      diagnostics: { ignore: ['KUBB_OUTPUT_PASSES_SKIPPED'] },
    })

    const result = await createKubb(config).generate()

    expect(result.diagnostics).toStrictEqual([])
  })

  it('reports an adapter crash as KUBB_ADAPTER_FAILED and stops without running the output passes', async () => {
    vi.mocked(runOutputPasses).mockClear()

    const { result, events } = await build(makeConfig({ adapter: failingAdapter() }))

    expect(result.success).toBe(false)
    expect(ofType({ events, type: 'kubb:diagnostic' }).map(({ data }) => `${data.code} ${data.message}`)).toStrictEqual([
      'KUBB_ADAPTER_FAILED adapter "oas" crashed: boom',
    ])
    expect(runOutputPasses).not.toHaveBeenCalled()
  })

  it('builds again from the same instance after a build released its context', async () => {
    const kubb = createKubb(makeConfig({ adapter: makeAdapter({ schemas: makeSchemas(2) }), plugins: [makeSchemaPlugin('types')] }))

    const first = await kubb.generate()
    const second = await kubb.generate()

    expect(second.files.map((file) => file.path)).toStrictEqual(first.files.map((file) => file.path))
    expect(second.files).toHaveLength(2)
  })
})

describe('createKubb with an array', () => {
  it("yields a config's result before it builds the next config", async () => {
    const parse = vi.fn(async () => ({ node: ast.factory.createInput(), document: null }))
    const later = makeConfig({ adapter: createMockedAdapter({ parse }) })

    const results = createKubb([makeConfig(), later]).generate()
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

    const results = await Array.fromAsync(createKubb([broken, config()]).generate())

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

    const [result] = await Array.fromAsync(createKubb([config]).generate())

    expect(result?.diagnostics).toMatchObject([{ code: 'KUBB_INVALID_CONFIG' }])
  })

  it('generates only the config at `only`', async () => {
    const parse = vi.fn(async () => ({ node: ast.factory.createInput(), document: null }))
    const other = makeConfig({ name: 'other', adapter: createMockedAdapter({ parse }) })

    const results = await Array.fromAsync(createKubb([other, makeConfig({ name: 'picked' })]).generate({ only: 1 }))

    expect(results.map(({ kubb }) => kubb.config.name)).toStrictEqual(['picked'])
    expect(parse).not.toHaveBeenCalled()
  })

  it('calls a listener added with kubb.on for every config', async () => {
    const kubb = createKubb([makeConfig({ name: 'first' }), makeConfig({ name: 'second' })])
    const names: Array<string | undefined> = []
    kubb.on('kubb:plugins:done', ({ config }) => names.push(config.name))

    await Array.fromAsync(kubb.generate())

    expect(names).toStrictEqual(['first', 'second'])
  })
})

describe('createKubb events', () => {
  const twoPlugins = (overrides: Partial<Config> = {}) =>
    makeConfig({ root: '/', adapter: makeAdapter({ schemas: makeSchemas(2) }), plugins: [makeSchemaPlugin('types'), makeSchemaPlugin('zod')], ...overrides })

  async function readAll(configs: Array<UserConfig>): Promise<Array<KubbEvent>> {
    const kubb = createKubb(configs)
    const reading = Array.fromAsync(kubb.events)
    await Array.fromAsync(kubb.generate())

    return reading
  }

  it('sends the same events for one config as for an array of one, and ends them', async () => {
    const kubb = createKubb(twoPlugins())
    const reading = Array.fromAsync(kubb.events)
    await kubb.generate()

    expect((await reading).map(({ type }) => type)).toStrictEqual((await readAll([twoPlugins()])).map(({ type }) => type))
  })

  it('stops one config with cancel() and ends its events', async () => {
    const reason = new Error('Stopped by the user')
    const kubb = createKubb(twoPlugins({ plugins: [makeSchemaPlugin('types', () => kubb.cancel(reason))] }))
    const reading = Array.fromAsync(kubb.events)

    await expect(kubb.generate()).rejects.toBe(reason)
    expect((await reading).at(0)?.type).toBe('kubb:run:start')
  })

  it('sends the steps, the plugins, and the result of a build in order', async () => {
    const events = await readAll([twoPlugins({ name: 'pets', output: { path: './gen', write: false, format: false, lint: false } })])

    expect(events.map(({ type, data }) => [type, 'step' in data ? data.step : undefined, 'name' in data ? data.name : undefined])).toStrictEqual([
      ['kubb:run:start', undefined, 'pets'],
      ['kubb:step:done', 'parse', undefined],
      ['kubb:step:start', 'plugins', undefined],
      ['kubb:action:start', 'plugins', 'types'],
      ['kubb:action:start', 'plugins', 'zod'],
      ['kubb:step:progress', 'plugins', undefined],
      ['kubb:step:progress', 'plugins', undefined],
      ['kubb:action:done', 'plugins', 'types'],
      ['kubb:action:done', 'plugins', 'zod'],
      ['kubb:step:done', 'plugins', undefined],
      ['kubb:step:start', 'files', undefined],
      ['kubb:step:progress', 'files', undefined],
      ['kubb:step:progress', 'files', undefined],
      ['kubb:step:progress', 'files', undefined],
      ['kubb:step:progress', 'files', undefined],
      ['kubb:step:done', 'files', undefined],
      ['kubb:run:done', undefined, undefined],
    ])
    expect(ofType({ events, type: 'kubb:step:start' }).map(({ data }) => data)).toStrictEqual([
      { step: 'plugins', total: 2 },
      { step: 'files', total: 4 },
    ])
    expect(new Set(events.map(({ run }) => run.id)).size).toBe(1)
  })

  it.each([
    { input: path.resolve('/srv/app/specs/petStore.yaml'), sent: path.join('specs', 'petStore.yaml') },
    { input: 'https://example.com/openapi.json?token=secret', sent: 'https://example.com/openapi.json' },
  ])('sends the input $input relative to the root and without a query, which can hold a token', async ({ input, sent }) => {
    const events = await readAll([makeConfig({ root: path.resolve('/srv/app'), input })])

    expect(ofType({ events, type: 'kubb:step:done' })[0]?.data).toMatchObject({ step: 'parse', input: sent })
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

  it('finishes a build whose reader throws or never reads again', async () => {
    const kubb = createKubb([twoPlugins()])
    const reading = (async () => {
      for await (const event of kubb.events) throw new Error(`Cannot send ${event.type}`)
    })()
    const [results] = await Promise.all([Array.fromAsync(kubb.generate()), expect(reading).rejects.toThrow('Cannot send kubb:run:start')])

    const stalled = createKubb([twoPlugins()])
    const [stalledResults] = await Promise.all([Array.fromAsync(stalled.generate()), stalled.events[Symbol.asyncIterator]().next()])

    expect([...results, ...stalledResults].map(({ success }) => success)).toStrictEqual([true, true])
  })

  it('gives the event loop a turn after each plugin and each batch of files', async () => {
    const kubb = createKubb([twoPlugins()])
    const read: Array<string> = []
    const reading = (async () => {
      for await (const { type } of kubb.events) {
        read.push(type)
        await new Promise((resolve) => setImmediate(resolve))
      }
    })()
    const readBefore: Array<number> = []
    for await (const _result of kubb.generate()) readBefore.push(read.length)
    await reading

    // A build that never yields would leave the reader at its first event.
    expect(readBefore[0]).toBeGreaterThan(5)
  })

  it.each(['cancel()', 'signal'])('stops the build and ends its events when stopped with %s', async (stopWith) => {
    const reason = new Error('Stopped by the user')
    const visited: Array<string | null | undefined> = []
    const controller = new AbortController()
    const configs = [
      makeConfig({
        adapter: makeAdapter({ schemas: makeSchemas(5) }),
        plugins: [
          makeSchemaPlugin('types', ({ name }) => {
            visited.push(name)
            if (stopWith === 'signal') controller.abort(reason)
            else kubb.cancel(reason)
          }),
        ],
      }),
      twoPlugins(),
    ]
    const kubb = createKubb(configs, { signal: controller.signal })
    const reading = Array.fromAsync(kubb.events)

    await expect(Array.fromAsync(kubb.generate())).rejects.toBe(reason)
    expect(visited).toStrictEqual(['Schema0'])
    expect((await reading).filter(({ type }) => type === 'kubb:run:start')).toHaveLength(1)
  })

  it('writes into the run it is given and leaves that run open for its host', async () => {
    const run = createRun({ id: 'run-1' })
    run.emit({ type: 'kubb:message', data: { level: 'info', message: 'before' } })
    await Array.fromAsync(createKubb([twoPlugins()], { run }).generate())
    run.emit({ type: 'kubb:message', data: { level: 'info', message: 'after' } })
    run.close()
    const events = await Array.fromAsync(run.events)

    expect(events.map(({ type }) => type)).toEqual(expect.arrayContaining(['kubb:run:start', 'kubb:run:done']))
    expect([events.at(0), events.at(-1)].map((event) => event?.type)).toStrictEqual(['kubb:message', 'kubb:message'])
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
