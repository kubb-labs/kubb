import { ast, type OperationNode, type SchemaNode } from '@kubb/ast'
import { createMockedAdapter } from '@kubb/core/mocks'
import { afterEach, beforeEach, describe, expect, it, test, vi } from 'vitest'
import { type Diagnostic, Diagnostics } from './diagnostics.ts'
import { Driver } from './driver.ts'
import type { Config, KubbHooks } from './types.ts'
import type { AdapterParseOptions } from './adapter.ts'
import type { Plugin, PluginVisitContext } from './plugin.ts'
import { memo, useKubb } from './composables.ts'
import { memoryStorage } from './storages/memoryStorage.ts'
import { createHarness, type Harness } from './harness/harness.ts'
import { Hookable } from './hookable.ts'
import { checkoutGitInput } from './gitInput.ts'

vi.mock('./gitInput.ts', async (importOriginal) => ({ ...(await importOriginal<typeof import('./gitInput.ts')>()), checkoutGitInput: vi.fn() }))

function makeConfig(overrides: Partial<Config> = {}): Config {
  return {
    root: '.',
    input: './petStore.yaml',
    output: { path: './gen' },
    adapter: createMockedAdapter(),
    plugins: [],
    storage: memoryStorage(),
    ...overrides,
  }
}

function makeDriver(config: Config, hooks = new Hookable<KubbHooks>()): Driver {
  return new Driver(config, { hooks })
}

describe('Driver#setup', () => {
  test('enforce: pre plugins run before normal and post plugins', async () => {
    const prePlugin = { name: 'pre', enforce: 'pre' as const, hooks: {} }
    const normalPlugin = { name: 'normal', hooks: {} }
    const postPlugin = { name: 'post', enforce: 'post' as const, hooks: {} }

    // intentionally declared in reverse order to verify sorting
    const driver = makeDriver(makeConfig({ plugins: [postPlugin, normalPlugin, prePlugin] }))
    await driver.setup()
    const names = [...driver.plugins.keys()]

    expect(names.indexOf('pre')).toBeLessThan(names.indexOf('normal'))
    expect(names.indexOf('normal')).toBeLessThan(names.indexOf('post'))
  })

  test('setup rejects with a config diagnostic when plugin dependencies form a cycle', async () => {
    const first = { name: 'first', dependencies: ['second'], hooks: {} }
    const second = { name: 'second', dependencies: ['first'], hooks: {} }

    const driver = makeDriver(makeConfig({ plugins: [first, second] }))

    await expect(driver.setup()).rejects.toThrow('Plugin dependencies form a cycle')
  })

  test.each([
    ['an uncalled plugin factory', { plugins: [function pluginTs() {}] }, 'plugins[0] is a function ("pluginTs"), not a plugin.', 'Call it: pluginTs()'],
    ['an uncalled adapter factory', { adapter: function adapterOas() {} }, 'adapter is a function ("adapterOas"), not an adapter.', 'Call it: adapterOas()'],
    [
      'a duplicate name',
      {
        plugins: [
          { name: 'dup', hooks: {} },
          { name: 'dup', hooks: {} },
        ],
      },
      'Plugin "dup" appears twice in `plugins`.',
      'Remove the duplicate, or merge its options.',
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

  test('plugin and post-plugin listeners fire in order, and dispose drops both for the next build', async () => {
    const calls: Array<string> = []
    const pluginHook = vi.fn(() => void calls.push('plugin'))
    const postPluginHook = vi.fn(() => void calls.push('post-plugin'))

    const plugin = { name: 'order-plugin', hooks: { 'kubb:plugin:start': pluginHook } } as unknown as Plugin
    const postPlugin = { name: 'order-post-plugin', enforce: 'post' as const, hooks: { 'kubb:plugin:start': postPluginHook } } as unknown as Plugin

    const hooks = new Hookable<KubbHooks>()
    const driver = makeDriver(makeConfig({ plugins: [plugin, postPlugin] }), hooks)
    await driver.setup()
    await hooks.callHook('kubb:plugin:start', { plugin: plugin as never })

    expect(calls).toStrictEqual(['plugin', 'post-plugin'])
    expect(hooks.listenerCount('kubb:plugin:start')).toBe(2)

    driver.dispose()

    expect(hooks.listenerCount('kubb:plugin:start')).toBe(0)

    await hooks.callHook('kubb:plugin:start', { plugin: plugin as never })

    expect(pluginHook).toHaveBeenCalledTimes(1)
    expect(postPluginHook).toHaveBeenCalledTimes(1)
  })
})

describe('PluginVisitContext diagnostics', () => {
  let driver: Driver

  beforeEach(async () => {
    driver = makeDriver(makeConfig({ plugins: [{ name: 'pluginA', hooks: {} }] }))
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

describe('Diagnostics in a plugin', () => {
  test('names the plugin in what its setup and visit hooks report, and keeps the details', async () => {
    const driver = makeDriver(
      makeConfig({
        adapter: inputAdapter(),
        plugins: [
          {
            name: 'a',
            setup: () => Diagnostics.info('starting'),
            hooks: { 'kubb:plugin:visit:end': () => Diagnostics.warn('Enum has no values', { help: 'Add values.' }) },
          },
          { name: 'b', hooks: { 'kubb:plugin:visit:end': () => Diagnostics.error('No support for Pet') } },
          {
            name: 'c',
            hooks: {
              'kubb:plugin:visit:end': () => {
                throw new Diagnostics.Error('Stopped')
              },
            },
          },
        ],
      }),
    )
    await driver.setup()
    const { diagnostics } = await driver.run()

    expect(diagnostics.filter(Diagnostics.isProblem)).toMatchObject([
      { code: 'KUBB_PLUGIN_INFO', severity: 'info', message: 'starting', plugin: 'a' },
      { code: 'KUBB_PLUGIN_WARNING', severity: 'warning', message: 'Enum has no values', help: 'Add values.', plugin: 'a' },
      { code: 'KUBB_PLUGIN_FAILED', severity: 'error', message: 'No support for Pet', plugin: 'b' },
      { code: 'KUBB_PLUGIN_FAILED', severity: 'error', message: 'Stopped', plugin: 'c' },
    ])
  })
})

describe('Driver#input', () => {
  const document = { openapi: '3.1.0' }

  test('holds the parsed node, and the deprecated inputNode reads the same node', async () => {
    const driver = makeDriver(makeConfig())
    await driver.setup()
    await driver.run()

    expect(driver.input?.node).toMatchObject({ kind: 'Input' })
    expect(driver.inputNode).toBe(driver.input?.node)
  })

  test.each([
    ['the document the adapter parsed', createMockedAdapter({ parse: async () => ({ node: ast.factory.createInput(), document }) }), document],
    ['null without an adapter', undefined, null],
  ])('gives setup %s', async (_label, adapter, expected) => {
    const setup = vi.fn()
    const driver = makeDriver(makeConfig({ adapter, plugins: [{ name: 'reader', setup, hooks: {} }] }))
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

describe('Driver visit hooks', () => {
  function visitPlugin(name: string, log: Array<string>, fail?: string): Plugin {
    return {
      name,
      hooks: {
        'kubb:plugin:visit:start'(ctx) {
          log.push(`${ctx.plugin.name}:start`)
        },
        'kubb:plugin:visit:schema'(node) {
          if (node.name === fail) throw new Error(`boom on ${fail}`)
          log.push(`${name}:schema:${node.name}`)
        },
        'kubb:plugin:visit:operation'(node) {
          log.push(`${name}:operation:${node.operationId}`)
        },
        'kubb:plugin:visit:end'() {
          log.push(`${name}:end`)
        },
      },
    }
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

  describe('duration', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    // Only a hook moves the fake clock, so each duration is exact.
    const wait = async (ms: number) => void (await vi.advanceTimersByTimeAsync(ms))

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
      const slow: Plugin = { name: 'slow', hooks: { 'kubb:plugin:visit:schema': () => wait(20) } }
      const fast: Plugin = { name: 'fast', hooks: { 'kubb:plugin:visit:schema': () => wait(1) } }

      const { ended, reported } = await runDurations([slow, fast])

      expect(ended).toStrictEqual([
        ['slow', 40],
        ['fast', 2],
      ])
      expect(reported).toStrictEqual(ended)
    })

    it('adds up the start hook and every visit hook of the plugin', async () => {
      const other: Plugin = { name: 'other', hooks: { 'kubb:plugin:visit:operation': () => wait(500) } }
      const every: Plugin = {
        name: 'every',
        hooks: {
          'kubb:plugin:start': ({ plugin }) => (plugin.name === 'every' ? wait(1) : undefined),
          'kubb:plugin:visit:start': () => wait(2),
          'kubb:plugin:visit:schema': () => wait(4),
          'kubb:plugin:visit:operation': () => wait(16),
          'kubb:plugin:visit:end': () => wait(64),
        },
      }

      const { ended } = await runDurations([other, every])

      expect(ended).toStrictEqual([
        ['other', 1000],
        ['every', 1 + 2 + 2 * 4 + 2 * 16 + 64],
      ])
    })

    it('keeps the time a plugin spent until it failed', async () => {
      const failing: Plugin = {
        name: 'failing',
        hooks: {
          async 'kubb:plugin:visit:schema'() {
            await wait(3)
            throw new Error('boom')
          },
        },
      }
      const other: Plugin = { name: 'other', hooks: { 'kubb:plugin:visit:schema': () => wait(20) } }

      const { ended, reported } = await runDurations([failing, other])

      expect(ended).toStrictEqual([
        ['failing', 3],
        ['other', 40],
      ])
      expect(reported).toStrictEqual(ended)
    })

    it('counts hooks that each take less than the reported precision', async () => {
      const tiny: Plugin = { name: 'tiny', hooks: { 'kubb:plugin:visit:schema': () => wait(0.004), 'kubb:plugin:visit:operation': () => wait(0.004) } }

      const { ended } = await runDurations([tiny])

      expect(ended).toStrictEqual([['tiny', 0.02]])
    })
  })

  it('drops warnings whose code diagnostics.ignore lists, but keeps errors', async () => {
    const reporter: Plugin = {
      name: 'reporter',
      hooks: {
        'kubb:plugin:setup'() {
          Diagnostics.report({ code: Diagnostics.code.unsupportedFormat, severity: 'warning', message: 'decimal' })
          Diagnostics.report({ code: Diagnostics.code.unsupportedFormat, severity: 'error', message: 'kept' })
          Diagnostics.report({ code: Diagnostics.code.deprecated, severity: 'warning', message: 'other' })
        },
      },
    }
    const driver = makeDriver(makeConfig({ plugins: [reporter], diagnostics: { ignore: ['KUBB_UNSUPPORTED_FORMAT'] } }))
    await driver.setup()

    const { diagnostics } = await driver.run()

    expect(diagnostics.filter(Diagnostics.isProblem).map((diagnostic) => diagnostic.message)).toStrictEqual(['kept', 'other'])
  })
})

describe('Driver bus hooks', () => {
  it('gives each listener of a driver-fired event its own plugin context as this and useKubb()', async () => {
    const seen: Array<{ name: string; same: boolean }> = []
    const listener = (name: string): Plugin => ({
      name,
      hooks: {
        'kubb:build:start'(this: PluginVisitContext) {
          seen.push({ name: useKubb<PluginVisitContext>().plugin.name, same: this === useKubb<PluginVisitContext>() })
        },
      },
    })
    const driver = makeDriver(makeConfig({ plugins: [listener('a'), listener('b')] }))
    await driver.setup()

    await driver.run()

    expect(seen).toStrictEqual([
      { name: 'a', same: true },
      { name: 'b', same: true },
    ])
  })

  it('runs memo() inside kubb:plugins:end', async () => {
    const values: Array<number> = []
    const plugin = (name: string): Plugin => ({
      name,
      hooks: {
        'kubb:plugins:end'() {
          values.push(memo('test:shared', () => values.length + 1))
        },
      },
    })
    const driver = makeDriver(makeConfig({ plugins: [plugin('a'), plugin('b')] }))
    await driver.setup()

    const { diagnostics } = await driver.run()

    expect(diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toStrictEqual([])
    expect(values).toStrictEqual([1, 1])
  })

  it('keeps the emitting hook context for an event fired inside a hook, and passes the own context last', async () => {
    const seen: Array<string> = []
    const emitter: Plugin = {
      name: 'emitter',
      hooks: {
        async 'kubb:build:start'() {
          await useKubb<PluginVisitContext>().hooks.callHook('kubb:info', { message: 'hi' })
        },
      },
    }
    const listener: Plugin = {
      name: 'listener',
      hooks: {
        'kubb:info'(...args: Array<unknown>) {
          seen.push(useKubb<PluginVisitContext>().plugin.name, (args.at(-1) as PluginVisitContext).plugin.name)
        },
      },
    }
    const driver = makeDriver(makeConfig({ plugins: [emitter, listener] }))
    await driver.setup()

    await driver.run()

    expect(seen).toStrictEqual(['emitter', 'listener'])
  })

  it('shares one visit context between bus hooks and the walk', async () => {
    const contexts: Array<unknown> = []
    const plugin: Plugin = {
      name: 'a',
      hooks: {
        'kubb:build:start'() {
          contexts.push(useKubb())
        },
        'kubb:plugin:visit:start'(ctx) {
          contexts.push(ctx)
        },
      },
    }
    const driver = makeDriver(makeConfig({ adapter: inputAdapter(), plugins: [plugin] }))
    await driver.setup()

    await driver.run()

    expect(contexts).toHaveLength(2)
    expect(contexts[0]).toBe(contexts[1])
  })

  it('runs every visit hook with this === ctx === useKubb()', async () => {
    const seen: Array<string> = []
    const check = (hook: string, self: unknown, ctx: PluginVisitContext) => {
      if (self === ctx && ctx === useKubb<PluginVisitContext>()) seen.push(hook)
    }
    const plugin: Plugin = {
      name: 'a',
      hooks: {
        'kubb:plugin:visit:start'(ctx) {
          check('start', this, ctx)
        },
        'kubb:plugin:visit:schema'(_node, ctx) {
          check('schema', this, ctx)
        },
        'kubb:plugin:visit:operation'(_node, ctx) {
          check('operation', this, ctx)
        },
        'kubb:plugin:visit:end'(ctx) {
          check('end', this, ctx)
        },
      },
    }
    const driver = makeDriver(makeConfig({ adapter: inputAdapter(), plugins: [plugin] }))
    await driver.setup()

    const { diagnostics } = await driver.run()

    expect(diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toStrictEqual([])
    expect(seen).toStrictEqual(['start', 'schema', 'schema', 'operation', 'operation', 'end'])
  })
})

describe('Driver#getResolver', () => {
  it('returns the resolver stored in memo, which published plugins read through ctx.driver', () => {
    const driver = makeDriver(makeConfig())
    const resolver = { pluginName: 'plugin-ts' }
    driver.memo.set('plugin-ts:resolver', resolver)

    expect(driver.getResolver('plugin-ts')).toBe(resolver)
  })

  it('throws KUBB_MOVED_TO_KIT when no resolver is stored', () => {
    expect(() => makeDriver(makeConfig()).getResolver('missing')).toThrow(
      expect.objectContaining({ diagnostic: expect.objectContaining({ code: Diagnostics.code.movedToKit }) }),
    )
  })
})
