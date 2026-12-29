import { ast, type OperationNode, type SchemaNode } from '@kubb/ast'
import { createMockedAdapter } from '@kubb/core/mocks'
import { afterEach, beforeEach, describe, expect, it, test, vi } from 'vitest'
import { type Diagnostic, Diagnostics } from './diagnostics.ts'
import { Driver } from './driver.ts'
import type { Config, KubbHooks } from './types.ts'
import type { AdapterParseOptions } from './adapter.ts'
import type { Plugin, PluginVisitContext, PluginVisitor } from './plugin.ts'
import { createHarness, type Harness } from './harness/harness.ts'
import { Hookable } from './hookable.ts'
import { checkoutGitInput } from './gitInput.ts'

vi.mock('./gitInput.ts', async (importOriginal) => ({ ...(await importOriginal<typeof import('./gitInput.ts')>()), checkoutGitInput: vi.fn() }))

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

function makeDriver(config: Config, hooks = new Hookable<KubbHooks>()): Driver {
  return new Driver(config, { hooks })
}

describe('Driver#setup', () => {
  test('runs a dependency first and keeps the declared order otherwise', async () => {
    const client = { meta: { name: 'client' }, dependencies: ['types'] }
    const docs = { meta: { name: 'docs' } }
    const types = { meta: { name: 'types' } }

    const driver = makeDriver(makeConfig({ plugins: [client, docs, types] }))
    await driver.setup()

    expect([...driver.plugins.keys()]).toStrictEqual(['docs', 'types', 'client'])
  })

  test('accepts a plugin with an empty hooks map', async () => {
    const driver = makeDriver(makeConfig({ plugins: [{ meta: { name: 'empty' }, hooks: {} }] as unknown as Array<Plugin> }))

    await expect(driver.setup()).resolves.toBeUndefined()
  })

  test('setup rejects with a config diagnostic when plugin dependencies form a cycle', async () => {
    const first = { meta: { name: 'first' }, dependencies: ['second'] }
    const second = { meta: { name: 'second' }, dependencies: ['first'] }

    const driver = makeDriver(makeConfig({ plugins: [first, second] }))

    await expect(driver.setup()).rejects.toThrow('Plugin dependencies form a cycle')
  })

  test.each([
    ['an uncalled plugin factory', { plugins: [function pluginTs() {}] }, 'plugins[0] is a function ("pluginTs"), not a plugin.', 'Call it: pluginTs()'],
    ['an uncalled adapter factory', { adapter: function adapterOas() {} }, 'adapter is a function ("adapterOas"), not an adapter.', 'Call it: adapterOas()'],
    [
      'a duplicate name',
      {
        plugins: [{ meta: { name: 'dup' } }, { meta: { name: 'dup' } }],
      },
      'Plugin "dup" appears twice in `plugins`.',
      'Remove the duplicate, or merge its options.',
    ],
    [
      'a plugin with hook listeners',
      { plugins: [{ meta: { name: 'listener' }, hooks: { 'kubb:plugins:end'() {} } }] },
      'Plugin "listener" has `hooks`, which Kubb no longer runs.',
      'Return `finalize` from `setup` to add files after every plugin ran. To read build events, call `kubb.hooks.hook()` where you run the build.',
    ],
  ])('setup rejects %s with KUBB_INVALID_PLUGIN_OPTIONS', async (_label, config, message, help) => {
    const driver = makeDriver(makeConfig(config as unknown as Partial<Config>))

    const error = await driver.setup().catch((caught: unknown) => caught)

    expect(Diagnostics.from(error)).toMatchObject({
      code: Diagnostics.code.invalidPluginOptions,
      message,
      location: { kind: 'config' },
      ...(help ? { help } : {}),
    })
  })
})

describe('PluginVisitContext diagnostics', () => {
  let driver: Driver

  beforeEach(async () => {
    driver = makeDriver(makeConfig({ plugins: [{ meta: { name: 'pluginA' } }] }))
    await driver.setup()
  })

  afterEach(() => {
    driver.hooks.removeAllHooks()
  })

  function context() {
    return driver.getContext(driver.plugins.get('pluginA')!)
  }

  function collect(fn: (ctx: PluginVisitContext) => void): Array<Diagnostic> {
    const diagnostics: Array<Diagnostic> = []
    Diagnostics.scope(
      (diagnostic) => diagnostics.push(diagnostic),
      () => fn(context()),
    )
    return diagnostics
  }

  // Only an error fails the build; every level is attributed to the plugin.
  it.each<['error' | 'warn' | 'info', string, string, boolean]>([
    ['error', Diagnostics.code.pluginFailed, 'error', true],
    ['info', Diagnostics.code.pluginInfo, 'info', false],
  ])('reports ctx.%s as a %s diagnostic attributed to the plugin', (method, code, severity, failsBuild) => {
    const diagnostics = collect((ctx) => ctx[method]('boom'))

    expect(diagnostics).toMatchObject([{ code, severity, message: 'boom', plugin: 'pluginA' }])
    expect(Diagnostics.hasError(diagnostics)).toBe(failsBuild)
  })

  it('keeps the original Error as the cause when ctx.error is passed an Error', () => {
    const cause = new Error('underlying')
    const diagnostics = collect((ctx) => ctx.error(cause))

    const [diagnostic] = diagnostics
    expect(diagnostic && Diagnostics.isProblem(diagnostic) ? diagnostic.cause : undefined).toBe(cause)
  })

  it('collects the diagnostic only and does not emit a live hook', () => {
    const onError = vi.fn()
    driver.hooks.hook('kubb:error', onError)

    collect((ctx) => ctx.error('boom'))

    expect(onError).not.toHaveBeenCalled()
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

  it('reads a file another plugin added after the context was created through ctx.getFile', async () => {
    const ctx = context()
    const file = ast.factory.createFile({ path: '/gen/pet.ts', baseName: 'pet.ts', sources: [], imports: [], exports: [] })

    expect(ctx.getFile('/gen/pet.ts')).toBeUndefined()
    await ctx.upsertFile(file)
    expect(ctx.getFile('/gen/pet.ts')).toMatchObject({ path: '/gen/pet.ts', baseName: 'pet.ts' })
  })

  it.each([['ctx.requirePlugin', () => context().requirePlugin('missing'), /Plugin "missing" is required by "pluginA" but not found/]])(
    'throws with the caller in the message when %s misses',
    (_name, requirePlugin, message) => {
      expect(requirePlugin).toThrowError(message)
    },
  )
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
  return createMockedAdapter({ parse: async () => ({ node: ast.factory.createInput({ schemas, operations }), document: null }) })
}

describe('Driver#input', () => {
  const document = { openapi: '3.1.0' }

  test('holds the parsed node', async () => {
    const driver = makeDriver(makeConfig())
    await driver.setup()
    await driver.run()

    expect(driver.input?.node).toMatchObject({ kind: 'Input' })
  })

  test.each([
    ['the document the adapter parsed', createMockedAdapter({ parse: async () => ({ node: ast.factory.createInput(), document }) }), document],
    ['null without an adapter', undefined, null],
  ])('gives setup %s', async (_label, adapter, expected) => {
    const setup = vi.fn()
    const driver = makeDriver(makeConfig({ adapter, plugins: [{ meta: { name: 'reader' }, setup }] }))
    await driver.setup()
    await driver.run()

    expect(setup).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ document: expected }))
  })
})

describe('Driver harness', () => {
  const gitInput = 'git+https://example.com/api.git#main:specs/openapi.yaml'
  const parseWith = async (harness?: Harness) => {
    vi.mocked(checkoutGitInput).mockResolvedValueOnce({ path: '/checkout/specs/openapi.yaml', dir: '/checkout', dispose: async () => {} })
    const parse = vi.fn(async (_source: unknown, _options?: AdapterParseOptions) => ({
      node: ast.factory.createInput({ operations: [], meta: { title: 'Pets' } }),
      document: null,
    }))
    const driver = new Driver(makeConfig({ input: gitInput, adapter: createMockedAdapter({ parse }) }), { hooks: new Hookable<KubbHooks>(), harness })

    await driver.setup()
    await driver.run()
    return parse.mock.calls[0]?.[1]?.harness
  }

  it('lets the harness of a host read the git checkout folder', async () => {
    const harness = await parseWith(createHarness({ root: '/project', security: { read: false }, locked: true }))

    // A refusal is a diagnostic; an allowed file that does not exist fails as a missing file.
    await expect(harness?.read('/checkout/specs/pet.yaml')).rejects.not.toBeInstanceOf(Diagnostics.Error)
    await expect(harness?.read('/project/pet.yaml')).rejects.toBeInstanceOf(Diagnostics.Error)
  })

  it('passes no harness when neither the host nor the config sets one', async () => {
    await expect(parseWith()).resolves.toBeUndefined()
  })
})

describe('Driver visitor', () => {
  function withVisitor(name: string, visitor: PluginVisitor): Plugin {
    return { meta: { name }, setup: () => ({ visitor }) }
  }

  function visitPlugin(name: string, log: Array<string>, fail?: string): Plugin {
    return withVisitor(name, {
      start(ctx) {
        log.push(`${ctx.plugin.name}:start`)
      },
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
    const driver = makeDriver(makeConfig({ adapter: inputAdapter(), plugins: [visitPlugin('visitA', log), visitPlugin('visitB', log)] }))
    await driver.setup()

    await driver.run()

    expect(log).toStrictEqual([
      'visitA:start',
      'visitB:start',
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
    const ended: Array<string> = []
    const hooks = new Hookable<KubbHooks>()
    hooks.hook('kubb:plugin:end', ({ plugin }) => {
      ended.push(plugin.name)
    })
    const driver = makeDriver(makeConfig({ adapter: inputAdapter(), plugins: [visitPlugin('boom', log, 'Store'), visitPlugin('after', log)] }), hooks)
    await driver.setup()

    const { diagnostics } = await driver.run()

    expect(log.filter((entry) => entry.startsWith('boom:'))).toStrictEqual(['boom:start', 'boom:schema:Pet'])
    expect(log.filter((entry) => entry.startsWith('after:'))).toHaveLength(6)
    expect(ended).toStrictEqual(['boom', 'after'])
    expect(diagnostics.filter((diagnostic) => diagnostic.kind === 'performance')).toHaveLength(2)
    expect(diagnostics.find((diagnostic) => diagnostic.severity === 'error')).toMatchObject({
      code: 'KUBB_PLUGIN_FAILED',
      message: 'While generating schema "Store": boom on Store',
      location: { kind: 'schema', pointer: '#/components/schemas/Store' },
    })
  })

  it('fails only the plugin whose kubb:plugin:start listener throws', async () => {
    const log: Array<string> = []
    const ended: Array<[string, boolean]> = []
    const hooks = new Hookable<KubbHooks>()
    hooks.hook('kubb:plugin:start', ({ plugin }) => {
      if (plugin.name === 'refused') throw new Error('no start')
    })
    hooks.hook('kubb:plugin:end', ({ plugin, success }) => void ended.push([plugin.name, success]))
    const driver = makeDriver(makeConfig({ adapter: inputAdapter(), plugins: [visitPlugin('refused', log), visitPlugin('after', log)] }), hooks)
    await driver.setup()

    const { diagnostics } = await driver.run()

    expect(log.filter((entry) => entry.startsWith('refused:'))).toStrictEqual([])
    expect(log.filter((entry) => entry.startsWith('after:'))).toHaveLength(6)
    expect(ended).toStrictEqual([
      ['refused', false],
      ['after', true],
    ])
    expect(diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toMatchObject([{ plugin: 'refused', message: 'no start' }])
  })

  describe('duration', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    // Only a step of a plugin moves the fake clock, so each duration is exact.
    const wait = async (ms: number) => void (await vi.advanceTimersByTimeAsync(ms))
    const perKind =
      ({ schema = 0, operation = 0 }: { schema?: number; operation?: number }): PluginVisitor['visit'] =>
      (node) =>
        wait(node.kind === 'Schema' ? schema : operation)

    async function runDurations(plugins: Array<Plugin>) {
      const ended: Array<[string, number]> = []
      const hooks = new Hookable<KubbHooks>()
      hooks.hook('kubb:plugin:end', ({ plugin, duration }) => void ended.push([plugin.name, duration]))
      const driver = makeDriver(makeConfig({ adapter: inputAdapter(), plugins }), hooks)
      await driver.setup()

      const { diagnostics } = await driver.run()
      return { ended, reported: diagnostics.filter(Diagnostics.isPerformance).map(({ plugin, duration }) => [plugin, duration]) }
    }

    it('leaves the time another plugin waits per schema out of a plugin duration', async () => {
      const slow = withVisitor('slow', { visit: perKind({ schema: 20 }) })
      const fast = withVisitor('fast', { visit: perKind({ schema: 1 }) })

      const { ended, reported } = await runDurations([slow, fast])

      expect(ended).toStrictEqual([
        ['slow', 40],
        ['fast', 2],
      ])
      expect(reported).toStrictEqual(ended)
    })

    it('adds up every visitor call and the finalize of the plugin', async () => {
      const other = withVisitor('other', { visit: perKind({ operation: 500 }) })
      const every: Plugin = {
        meta: { name: 'every' },
        setup: () => ({
          visitor: {
            start: () => wait(2),
            visit: perKind({ schema: 4, operation: 16 }),
            end: () => wait(64),
          },
          finalize: () => wait(128),
        }),
      }

      const { ended } = await runDurations([other, every])

      expect(ended).toStrictEqual([
        ['other', 1000],
        ['every', 2 + 2 * 4 + 2 * 16 + 64 + 128],
      ])
    })

    it('keeps the time a plugin spent until it failed', async () => {
      const failing = withVisitor('failing', {
        async visit() {
          await wait(3)
          throw new Error('boom')
        },
      })
      const other = withVisitor('other', { visit: perKind({ schema: 20 }) })

      const { ended, reported } = await runDurations([failing, other])

      expect(ended).toStrictEqual([
        ['failing', 3],
        ['other', 40],
      ])
      expect(reported).toStrictEqual(ended)
    })

    it('counts visitor calls that each take less than the reported precision', async () => {
      const tiny = withVisitor('tiny', { visit: () => wait(0.004) })

      const { ended } = await runDurations([tiny])

      expect(ended).toStrictEqual([['tiny', 0.02]])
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
    const driver = makeDriver(makeConfig({ plugins: [reporter], diagnostics: { ignore: ['KUBB_UNSUPPORTED_FORMAT'] } }))
    await driver.setup()

    const { diagnostics } = await driver.run()

    expect(diagnostics.filter(Diagnostics.isProblem).map((diagnostic) => diagnostic.message)).toStrictEqual(['kept', 'other'])
  })
})

describe('Driver walk', () => {
  it('calls the visitor in order, each time with the same context', async () => {
    const seen: Array<string> = []
    const contexts = new Set<PluginVisitContext>()
    const record = (call: string, ctx: PluginVisitContext) => {
      seen.push(call)
      contexts.add(ctx)
    }
    const plugin: Plugin = {
      meta: { name: 'a' },
      setup: () => ({
        visitor: {
          start: (ctx) => record('start', ctx),
          visit: (node, ctx) => record(node.kind, ctx),
          end: (ctx) => record('end', ctx),
        },
      }),
    }
    const driver = makeDriver(makeConfig({ adapter: inputAdapter(), plugins: [plugin] }))
    await driver.setup()

    const { diagnostics } = await driver.run()

    expect(diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toStrictEqual([])
    expect(seen).toStrictEqual(['start', 'Schema', 'Schema', 'Operation', 'Operation', 'end'])
    expect(contexts.size).toBe(1)
  })

  it('fires kubb:plugins:progress after every plugin visited a node', async () => {
    const hooks = new Hookable<KubbHooks>()
    const progress: Array<string> = []
    hooks.hook('kubb:plugins:progress', ({ completed, total }) => void progress.push(`${completed}/${total}`))
    const driver = makeDriver(makeConfig({ adapter: inputAdapter(), plugins: [{ meta: { name: 'a' }, setup: () => ({ visitor: {} }) }] }), hooks)
    await driver.setup()

    await driver.run()

    expect(progress).toStrictEqual(['1/4', '2/4', '3/4', '4/4'])
  })
})

describe('Driver finalize', () => {
  function file(name: string) {
    return ast.factory.createFile({ baseName: `${name}.ts`, path: `/gen/${name}.ts`, sources: [], imports: [], exports: [] })
  }

  it('runs after the walk of every plugin, in plugin order, with the files so far', async () => {
    const seen: Array<string> = []
    const plugin = (name: string): Plugin => ({
      meta: { name },
      setup: () => ({
        files: [file(name)],
        visitor: { end: () => void seen.push(`${name}:end`) },
        finalize(files) {
          seen.push(`${name}:finalize:${files.map((item) => item.baseName).join(',')}`)

          return [file(`${name}-index`)]
        },
      }),
    })
    const driver = makeDriver(makeConfig({ adapter: inputAdapter(), plugins: [plugin('a'), plugin('b')] }))
    await driver.setup()

    const { files } = await driver.run()

    expect(seen).toStrictEqual(['a:end', 'b:end', 'a:finalize:a.ts,b.ts', 'b:finalize:a.ts,b.ts,a-index.ts'])
    expect(files.map((item) => item.baseName)).toStrictEqual(['a.ts', 'b.ts', 'a-index.ts', 'b-index.ts'])
  })

  it('runs without an adapter and gets the plugin context', async () => {
    const finalize = vi.fn()
    const driver = makeDriver(makeConfig({ adapter: undefined, plugins: [{ meta: { name: 'a' }, setup: () => ({ finalize }) }, { meta: { name: 'b' } }] }))
    await driver.setup()

    await driver.run()

    expect(finalize).toHaveBeenCalledTimes(1)
    const ctx = finalize.mock.calls[0]?.[1] as PluginVisitContext
    expect(ctx.plugin.name).toBe('a')
    expect(ctx.plugins.map((plugin) => plugin.name)).toStrictEqual(['a', 'b'])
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
    const driver = makeDriver(makeConfig({ plugins: [plugin] }))
    await driver.setup()

    const { files } = await driver.run()

    expect(files).toHaveLength(1)
    expect(files[0]?.sources.map((item) => item.name)).toStrictEqual(['first', 'second'])
  })

  it('fails the plugin whose finalize throws and keeps the files of the others', async () => {
    const failing: Plugin = {
      meta: { name: 'failing' },
      setup: () => ({
        finalize() {
          throw new Error('no index')
        },
      }),
    }
    const other: Plugin = { meta: { name: 'other' }, setup: () => ({ finalize: () => [file('other')] }) }
    const hooks = new Hookable<KubbHooks>()
    const ended: Array<[string, boolean]> = []
    hooks.hook('kubb:plugin:end', ({ plugin, success }) => void ended.push([plugin.name, success]))
    const driver = makeDriver(makeConfig({ plugins: [failing, other] }), hooks)
    await driver.setup()

    const { diagnostics, files } = await driver.run()

    expect(diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toMatchObject([{ plugin: 'failing', message: 'no index' }])
    expect(ended).toStrictEqual([
      ['failing', false],
      ['other', true],
    ])
    expect(files.map((item) => item.baseName)).toStrictEqual(['other.ts'])
  })

  it('skips the finalize of a plugin whose visitor failed', async () => {
    const finalize = vi.fn()
    const plugin: Plugin = {
      meta: { name: 'a' },
      setup: () => ({
        visitor: {
          start() {
            throw new Error('no start')
          },
        },
        finalize,
      }),
    }
    const driver = makeDriver(makeConfig({ adapter: inputAdapter(), plugins: [plugin] }))
    await driver.setup()

    await driver.run()

    expect(finalize).not.toHaveBeenCalled()
  })
})

describe('Driver#memo', () => {
  it('shares a value between plugins for one build and forgets it on dispose', async () => {
    const compute = vi.fn(() => 'shared')
    const makePlugin = (name: string): Plugin => ({
      meta: { name },
      setup(_options, ctx) {
        expect(ctx.memo('test:names', compute)).toBe('shared')
      },
    })
    const driver = makeDriver(makeConfig({ plugins: [makePlugin('first'), makePlugin('second')] }))
    await driver.setup()
    await driver.setupPlugins()
    expect(compute).toHaveBeenCalledTimes(1)

    driver.dispose()

    expect(driver.memo.has('test:names')).toBe(false)
  })
})
