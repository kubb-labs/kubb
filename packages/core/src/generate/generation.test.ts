import { ast, type OperationNode, type SchemaNode } from '@kubb/ast'
import { afterEach, beforeEach, describe, expect, it, test, vi } from 'vitest'
import { createMockedAdapter } from '../testing.ts'
import { type Diagnostic, Diagnostics } from '../diagnostics/diagnostics.ts'
import { Generation, createTemplateContext } from './generation.ts'
import type { Config } from '../config/config.ts'
import type { Plugin, Template, TemplateContext } from '../extension/plugin.ts'
import type { PluginParts } from '../extension/plugin-setup.ts'
import type { KubbEvent } from '../run/events.ts'
import { createRun, type Run } from '../run/create-run.ts'
import { checkoutGitInput } from '../input/git-input.ts'

vi.mock('../input/git-input.ts', async (importOriginal) => ({ ...(await importOriginal<typeof import('../input/git-input.ts')>()), checkoutGitInput: vi.fn() }))

function makeConfig(overrides: Partial<Config> = {}): Config {
  return {
    root: '.',
    input: './petStore.yaml',
    output: { path: './gen', write: false },
    adapter: createMockedAdapter(),
    plugins: [],
    ...overrides,
  }
}

function makeGeneration(config: Config, run?: Run): Generation {
  return new Generation(config, { run })
}

/**
 * Runs a build over `plugins` and returns its diagnostics and files with the events it sent.
 */
async function runPlugins(plugins: Array<Plugin>) {
  const run = createRun()
  const generation = makeGeneration(makeConfig({ adapter: inputAdapter(), plugins }), run)
  generation.resolve()
  const result = await generation.runPasses()
  run.close()

  return { ...result, events: await Array.fromAsync(run.events) }
}

function endedPlugins(events: Array<KubbEvent>) {
  return events.flatMap(({ type, data }) => (type === 'kubb:action:done' && data.kind === 'plugin' ? [data] : []))
}

describe('resolve', () => {
  test('runs a dependency first and keeps the declared order otherwise', async () => {
    const client = { meta: { name: 'client' }, dependencies: ['types'] }
    const docs = { meta: { name: 'docs' } }
    const types = { meta: { name: 'types' } }

    const generation = makeGeneration(makeConfig({ plugins: [client, docs, types] }))
    generation.resolve()

    expect([...generation.plugins.keys()]).toStrictEqual(['docs', 'types', 'client'])
  })

  test('setup rejects with a config diagnostic when plugin dependencies form a cycle', async () => {
    const first = { meta: { name: 'first' }, dependencies: ['second'] }
    const second = { meta: { name: 'second' }, dependencies: ['first'] }

    const generation = makeGeneration(makeConfig({ plugins: [first, second] }))

    expect(() => generation.resolve()).toThrow('Plugin dependencies form a cycle')
  })

  test.each([
    {
      title: 'an uncalled plugin factory',
      config: { plugins: [function pluginTs() {}] },
      message: 'plugins[0] is a function ("pluginTs"), not a plugin.',
      help: 'Call it: pluginTs()',
    },
    {
      title: 'an uncalled factory of defineExtension',
      config: { plugins: [Object.assign(() => ({}), { kind: 'plugin', meta: { name: 'plugin-zod' } })] },
      message: 'plugins[0] is the factory of "plugin-zod", not a plugin.',
      help: 'Call the factory, such as `pluginTs()`.',
    },
    {
      title: 'a duplicate name',
      config: { plugins: [{ meta: { name: 'dup' } }, { meta: { name: 'dup' } }] },
      message: 'Plugin "dup" appears twice in `plugins`.',
      help: 'Remove the duplicate, or merge its options.',
    },
    {
      title: 'a plugin with hook listeners',
      config: { plugins: [{ meta: { name: 'listener' }, hooks: { 'kubb:plugins:done'() {} } }] },
      message: 'Plugin "listener" has `hooks`, so it was built for Kubb 5.',
      help: 'Install a version of "listener" that supports Kubb 6. In your own plugin, move the listeners to `finalize`.',
    },
  ])('setup rejects $title with KUBB_INVALID_PLUGIN_OPTIONS', async ({ config, message, help }) => {
    const generation = makeGeneration(makeConfig(config as unknown as Partial<Config>))

    const error = (() => {
      try {
        return generation.resolve()
      } catch (caught) {
        return caught
      }
    })()

    expect(Diagnostics.from(error)).toMatchObject({
      code: Diagnostics.code.invalidPluginOptions,
      message,
      location: { kind: 'config' },
      ...(help ? { help } : {}),
    })
  })

  it('skips the `pluginBarrel()` of Kubb 5, which has `hooks` and an older version', () => {
    const pluginBarrel = { meta: { name: 'plugin-barrel', version: '5.45.6' }, hooks: { 'kubb:plugins:end'() {} } }
    const generation = makeGeneration(makeConfig({ plugins: [pluginBarrel, { meta: { name: 'pluginA' } }] as unknown as Config['plugins'] }))

    generation.resolve()

    expect([...generation.plugins.keys()]).toStrictEqual(['pluginA'])
  })
})

describe('Diagnostics in a plugin', () => {
  // `setup`, a template and `finalize` each run in their own step, and a plain throw has to end up as a coded problem in all of them.
  // A template adds the schema to the message of an uncoded error, as in `While generating schema "Pet": plain`.
  it.each(['setup', 'template', 'finalize'] as const)('turns whatever is thrown in %s into a problem of the plugin', async (step) => {
    const thrown = [
      { error: new Error('plain'), problem: { code: 'KUBB_PLUGIN_FAILED', severity: 'error', message: expect.stringMatching(/plain$/), plugin: 'a' } },
      {
        error: new TypeError('no property'),
        problem: { code: 'KUBB_PLUGIN_FAILED', severity: 'error', message: expect.stringMatching(/no property$/), plugin: 'a' },
      },
      {
        error: new Diagnostics.Error('coded', { code: Diagnostics.code.refNotFound }),
        problem: { code: 'KUBB_REF_NOT_FOUND', severity: 'error', message: 'coded', plugin: 'a' },
      },
    ]

    for (const { error, problem } of thrown) {
      function fail(at: typeof step): null {
        if (at === step) throw error
        return null
      }
      const { diagnostics } = await runPlugins([
        {
          meta: { name: 'a' },
          setup: (): PluginParts => {
            fail('setup')
            return { templates: [{ kind: 'Schema', render: () => fail('template') }], finalize: () => void fail('finalize') }
          },
        },
      ])

      expect(diagnostics.filter(Diagnostics.isProblem)).toMatchObject([problem])
    }
  })

  it('names the plugin in what its setup and finalize report, and keeps the details', async () => {
    const location = { kind: 'schema', pointer: '#/components/schemas/Status' } as const
    const { diagnostics } = await runPlugins([
      {
        meta: { name: 'a' },
        setup: (): PluginParts => {
          Diagnostics.info('starting')
          return { finalize: () => Diagnostics.warn('Enum has no values', { help: 'Add values.', location }) }
        },
      },
      {
        meta: { name: 'b' },
        setup: (): PluginParts => ({
          finalize: () => {
            Diagnostics.error('first')
            Diagnostics.error('second', { code: Diagnostics.code.refNotFound })
          },
        }),
      },
    ])

    expect(diagnostics.filter(Diagnostics.isProblem)).toStrictEqual([
      { code: 'KUBB_PLUGIN_INFO', severity: 'info', message: 'starting', plugin: 'a' },
      { code: 'KUBB_PLUGIN_WARNING', severity: 'warning', message: 'Enum has no values', help: 'Add values.', location, plugin: 'a' },
      { code: 'KUBB_PLUGIN_FAILED', severity: 'error', message: 'first', plugin: 'b' },
      { code: 'KUBB_REF_NOT_FOUND', severity: 'error', message: 'second', plugin: 'b' },
    ])
  })

  it('names the plugin that throws a Diagnostics.Error with only a message', async () => {
    const { diagnostics } = await runPlugins([
      {
        meta: { name: 'a' },
        setup: (): PluginParts => ({
          finalize: () => {
            throw new Diagnostics.Error('No support for Pet', { help: 'Exclude it.' })
          },
        }),
      },
    ])

    expect(diagnostics.filter(Diagnostics.isProblem)).toMatchObject([
      { code: 'KUBB_PLUGIN_FAILED', severity: 'error', message: 'No support for Pet', help: 'Exclude it.', plugin: 'a' },
    ])
  })
})

describe('TemplateContext diagnostics', () => {
  let generation: Generation

  beforeEach(async () => {
    generation = makeGeneration(makeConfig({ plugins: [{ meta: { name: 'pluginA' } }] }))
    generation.resolve()
  })

  function context() {
    return createTemplateContext(generation, generation.plugins.get('pluginA')!)
  }

  function collect(fn: (ctx: TemplateContext) => void): Array<Diagnostic> {
    const diagnostics: Array<Diagnostic> = []
    Diagnostics.scope(
      (diagnostic) => diagnostics.push(diagnostic),
      () => fn(context()),
    )
    return diagnostics
  }

  // Only an error fails the build; every level is attributed to the plugin.
  it.each<{ level: 'error' | 'info'; code: string; failsBuild: boolean }>([
    { level: 'error', code: Diagnostics.code.pluginFailed, failsBuild: true },
    { level: 'info', code: Diagnostics.code.pluginInfo, failsBuild: false },
  ])('reports ctx.$level as a $code diagnostic attributed to the plugin', ({ level, code, failsBuild }) => {
    const diagnostics = collect((ctx) => ctx[level]('boom'))

    expect(diagnostics).toMatchObject([{ code, severity: level, message: 'boom', plugin: 'pluginA' }])
    expect(Diagnostics.hasError(diagnostics)).toBe(failsBuild)
  })

  it('keeps the original Error as the cause when ctx.error is passed an Error', () => {
    const cause = new Error('underlying')
    const diagnostics = collect((ctx) => ctx.error(cause))

    const [diagnostic] = diagnostics
    expect(diagnostic && Diagnostics.isProblem(diagnostic) ? diagnostic.cause : undefined).toBe(cause)
  })

  it('sends no event for a diagnostic it reports, since the build sends it once at the end', async () => {
    const { diagnostics, events } = await runPlugins([{ meta: { name: 'a' }, setup: (): PluginParts => ({ finalize: (_files, ctx) => ctx.error('boom') }) }])

    expect(diagnostics).toMatchObject([{ message: 'boom' }, { kind: 'performance' }])
    expect(events.filter(({ type }) => type === 'kubb:diagnostic' || type === 'kubb:message')).toStrictEqual([])
  })

  it('lets a Diagnostics.Error passed to ctx.error keep its own code over the options', () => {
    const error = new Diagnostics.Error({ code: Diagnostics.code.refNotFound, severity: 'error', message: 'missing', help: 'own help' })

    expect(collect((ctx) => ctx.error(error, { code: Diagnostics.code.pluginFailed, help: 'other', location: { kind: 'config' } }))).toMatchObject([
      { code: Diagnostics.code.refNotFound, help: 'own help', location: { kind: 'config' } },
    ])
  })

  it('applies the help and location options to ctx.warn', () => {
    const location = { kind: 'schema', pointer: '#/components/schemas/Status' } as const

    expect(collect((ctx) => ctx.warn('Enum has no values', { help: 'Add values.', location }))).toMatchObject([
      { code: Diagnostics.code.pluginWarning, severity: 'warning', message: 'Enum has no values', help: 'Add values.', location },
    ])
  })

  it('reads a file another plugin added after the context was created through ctx.getFile', () => {
    const ctx = context()
    const file = ast.factory.createFile({ path: '/gen/pet.ts', baseName: 'pet.ts', sources: [], imports: [], exports: [] })

    expect(ctx.getFile('/gen/pet.ts')).toBeUndefined()
    generation.fileManager.add(file)
    expect(ctx.getFile('/gen/pet.ts')).toMatchObject({ path: '/gen/pet.ts', baseName: 'pet.ts' })
  })
})

function inputAdapter() {
  const schemas: Array<SchemaNode> = [
    ast.factory.createSchema({ type: 'object', name: 'Pet', properties: [], pointer: '#/components/schemas/Pet' }),
    ast.factory.createSchema({ type: 'object', name: 'Store', properties: [], pointer: '#/components/schemas/Store' }),
  ]
  const operations: Array<OperationNode> = [
    ast.factory.createOperation({ operationId: 'getPet', method: 'GET', path: '/pet', pointer: '#/paths/~1pet/get' }),
    ast.factory.createOperation({ operationId: 'listPets', method: 'GET', path: '/pets', pointer: '#/paths/~1pets/get' }),
  ]
  return createMockedAdapter({ parse: async () => ({ node: ast.factory.createInput({ schemas, operations }) }) })
}

describe('generation input', () => {
  test('gives setup the document the adapter parsed', async () => {
    const document = { openapi: '3.1.0' }
    const adapter = createMockedAdapter({ parse: async () => ({ node: ast.factory.createInput(), document }) })
    const setup = vi.fn()
    const generation = makeGeneration(makeConfig({ adapter, plugins: [{ meta: { name: 'reader' }, setup }] }))
    generation.resolve()
    await generation.runPasses()

    expect(setup).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ document }))
  })
})

describe('generation git input', () => {
  it('checks out with the git options of the host and hands the adapter the checkout folder', async () => {
    const dispose = vi.fn(async () => {})
    vi.mocked(checkoutGitInput).mockResolvedValueOnce({ path: '/checkout/specs/openapi.yaml', dir: '/checkout', dispose })
    const parse = vi.fn(async () => ({ node: ast.factory.createInput({ operations: [], meta: { title: 'Pets' } }) }))
    const input = 'git+https://example.com/api.git#main:specs/openapi.yaml'
    const git = { publicOnly: true, authorization: 'Basic dGVzdA==' }
    const generation = new Generation(makeConfig({ input, adapter: createMockedAdapter({ parse }) }), { git })

    generation.resolve()
    await generation.runPasses()

    expect(checkoutGitInput).toHaveBeenCalledExactlyOnceWith(input, expect.any(AbortSignal), git)
    expect(parse).toHaveBeenCalledWith({ type: 'path', path: '/checkout/specs/openapi.yaml', root: '/checkout' }, expect.anything())
    expect(dispose).toHaveBeenCalledOnce()
  })
})

type Visit = (node: SchemaNode | OperationNode, ctx: TemplateContext) => unknown
type Walk = { visit?: Visit; end?: (ctx: TemplateContext) => unknown }

// One template per node kind: `visit` for each schema and operation, `end` for all operations once.
function walkTemplates({ visit, end }: Walk): Array<Template> {
  return [
    {
      kind: 'Schema',
      render: async (node, ctx) => {
        await visit?.(node, ctx)
      },
    },
    {
      kind: 'Operation',
      render: async (node, ctx) => {
        await visit?.(node, ctx)
      },
    },
    {
      kind: 'Operations',
      render: async (_node, ctx) => {
        await end?.(ctx)
      },
    },
  ]
}

describe('generation walk', () => {
  function withTemplates(name: string, walk: Walk, parts: Partial<PluginParts> = {}): Plugin {
    return { meta: { name }, setup: () => ({ ...parts, templates: walkTemplates(walk) }) }
  }

  function visitPlugin(name: string, log: Array<string>, fail?: string): Plugin {
    return withTemplates(name, {
      visit(node) {
        if (node.kind === 'Operation') {
          log.push(`${name}:operation:${node.operationId}`)
          return
        }
        if (node.name === fail) throw new Error(`boom on ${fail}`)
        log.push(`${name}:schema:${node.name}`)
      },
      end() {
        log.push(`${name}:end`)
      },
    })
  }

  it('walks schemas before operations, node-outer in plugin order', async () => {
    const log: Array<string> = []
    const generation = makeGeneration(makeConfig({ adapter: inputAdapter(), plugins: [visitPlugin('visitA', log), visitPlugin('visitB', log)] }))
    generation.resolve()

    await generation.runPasses()

    expect(log).toStrictEqual([
      'visitA:schema:Pet',
      'visitB:schema:Pet',
      'visitA:schema:Store',
      'visitB:schema:Store',
      'visitA:operation:getPet',
      'visitB:operation:getPet',
      'visitA:operation:listPets',
      'visitB:operation:listPets',
      'visitA:end',
      'visitB:end',
    ])
  })

  it('stops a failing visit plugin with its crash site, and every plugin still ends with a timing', async () => {
    const log: Array<string> = []

    const { diagnostics, events } = await runPlugins([visitPlugin('boom', log, 'Store'), visitPlugin('after', log)])

    expect(log.filter((entry) => entry.startsWith('boom:'))).toStrictEqual(['boom:schema:Pet'])
    expect(log.filter((entry) => entry.startsWith('after:'))).toHaveLength(5)
    expect(endedPlugins(events)).toMatchObject([
      { name: 'boom', status: 'failed', error: { message: expect.any(String) } },
      { name: 'after', status: 'success' },
    ])
    expect(diagnostics.filter((diagnostic) => diagnostic.kind === 'performance')).toHaveLength(2)
    expect(diagnostics.find((diagnostic) => diagnostic.severity === 'error')).toMatchObject({
      code: 'KUBB_PLUGIN_FAILED',
      message: 'While generating schema "Store": boom on Store',
      location: { kind: 'schema', pointer: '#/components/schemas/Store' },
    })
  })

  describe('duration', () => {
    beforeEach(() => {
      // The build waits for a real turn of the event loop between plugins.
      vi.useFakeTimers({ toFake: ['performance'] })
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    // Only a step of a plugin moves the fake clock, so each duration is exact.
    const wait = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms)
    }
    const perKind =
      ({ schema = 0, operation = 0 }: { schema?: number; operation?: number }): Visit =>
      (node) =>
        wait(node.kind === 'Schema' ? schema : operation)

    async function runDurations(plugins: Array<Plugin>) {
      const { events } = await runPlugins(plugins)

      return endedPlugins(events).map(({ name, duration }) => [name, duration])
    }

    it('adds up every template call and the finalize of the plugin', async () => {
      const other = withTemplates('other', { visit: perKind({ operation: 500 }) })
      const every = withTemplates('every', { visit: perKind({ schema: 4, operation: 16 }), end: () => wait(64) }, { finalize: () => wait(128) })

      expect(await runDurations([other, every])).toStrictEqual([
        ['other', 1000],
        ['every', 2 * 4 + 2 * 16 + 64 + 128],
      ])
    })

    it('counts template calls that each take less than the reported precision', async () => {
      const tiny = withTemplates('tiny', { visit: () => wait(0.004) })

      expect(await runDurations([tiny])).toStrictEqual([['tiny', 0.02]])
    })
  })

  it('drops warnings whose code diagnostics.ignore lists, but keeps errors', async () => {
    const reporter: Plugin = {
      meta: { name: 'reporter' },
      setup() {
        Diagnostics.report({ code: Diagnostics.code.unsupportedFormat, severity: 'warning', message: 'decimal' })
        Diagnostics.report({ code: Diagnostics.code.unsupportedFormat, severity: 'error', message: 'kept' })
        Diagnostics.report({ code: Diagnostics.code.deprecated, severity: 'warning', message: 'other' })
      },
    }
    const generation = makeGeneration(makeConfig({ plugins: [reporter], diagnostics: { ignore: ['KUBB_UNSUPPORTED_FORMAT'] } }))
    generation.resolve()

    const { diagnostics } = await generation.runPasses()

    expect(diagnostics.filter(Diagnostics.isProblem).map((diagnostic) => diagnostic.message)).toStrictEqual(['kept', 'other'])
  })
})

describe('generation finalize', () => {
  function file(name: string) {
    return ast.factory.createFile({ baseName: `${name}.ts`, path: `/gen/${name}.ts`, sources: [], imports: [], exports: [] })
  }

  it('runs after the walk of every plugin, in plugin order, with the files so far', async () => {
    const seen: Array<string> = []
    const plugin = (name: string): Plugin => ({
      meta: { name },
      setup: (): PluginParts => ({
        files: [file(name)],
        templates: walkTemplates({ end: () => void seen.push(`${name}:end`) }),
        finalize(files) {
          seen.push(`${name}:finalize:${files.map((item) => item.baseName).join(',')}`)

          return [file(`${name}-index`)]
        },
      }),
    })
    const generation = makeGeneration(makeConfig({ adapter: inputAdapter(), plugins: [plugin('a'), plugin('b')] }))
    generation.resolve()

    const { files } = await generation.runPasses()

    expect(seen).toStrictEqual(['a:end', 'b:end', 'a:finalize:a.ts,b.ts', 'b:finalize:a.ts,b.ts,a-index.ts'])
    expect(files.map((item) => item.baseName)).toStrictEqual(['a.ts', 'b.ts', 'a-index.ts', 'b-index.ts'])
  })

  it('runs without an adapter and gets the plugin context', async () => {
    const finalize = vi.fn()
    const generation = makeGeneration(
      makeConfig({ adapter: undefined, plugins: [{ meta: { name: 'a' }, setup: () => ({ finalize }) }, { meta: { name: 'b' } }] }),
    )
    generation.resolve()

    await generation.runPasses()

    expect(finalize).toHaveBeenCalledTimes(1)
    const ctx = finalize.mock.calls[0]?.[1] as TemplateContext
    expect(ctx.plugin.name).toBe('a')
    expect(ctx.plugins.map((plugin) => plugin.name)).toStrictEqual(['a', 'b'])
    expect(ctx.adapter).toBeUndefined()
  })

  it('merges a returned file into the file with the same path', async () => {
    const source = (name: string) => ast.factory.createSource({ name, nodes: [ast.factory.createText(`export const ${name} = 1`)] })
    const plugin: Plugin = {
      meta: { name: 'a' },
      setup: () => ({
        files: [{ ...file('index'), sources: [source('first')] }],
        finalize: () => [{ ...file('index'), sources: [source('second')] }],
      }),
    }
    const generation = makeGeneration(makeConfig({ plugins: [plugin] }))
    generation.resolve()

    const { files } = await generation.runPasses()

    expect(files).toHaveLength(1)
    expect(files[0]?.sources.map((item) => item.name)).toStrictEqual(['first', 'second'])
  })

  it('skips the finalize of a plugin whose template failed', async () => {
    const finalize = vi.fn()
    const plugin: Plugin = {
      meta: { name: 'a' },
      setup: () => ({
        templates: walkTemplates({
          visit() {
            throw new Error('no visit')
          },
        }),
        finalize,
      }),
    }
    const generation = makeGeneration(makeConfig({ adapter: inputAdapter(), plugins: [plugin] }))
    generation.resolve()

    await generation.runPasses()

    expect(finalize).not.toHaveBeenCalled()
  })
})

describe('generation memo', () => {
  it('shares a value between plugins for one build and forgets it on dispose', async () => {
    const compute = vi.fn(() => 'shared')
    const makePlugin = (name: string): Plugin => ({
      meta: { name },
      setup(_options, ctx) {
        expect(ctx.memo('test:names', compute)).toBe('shared')
      },
    })
    const generation = makeGeneration(makeConfig({ plugins: [makePlugin('first'), makePlugin('second')] }))
    generation.resolve()
    await generation.setupPlugins()
    expect(compute).toHaveBeenCalledTimes(1)

    generation.dispose()

    expect(generation.memo.has('test:names')).toBe(false)
  })
})
