import { createMockedAdapter } from '@kubb/core/mocks'
import { describe, expect, expectTypeOf, it, vi } from 'vitest'
import { version } from '../package.json'
import { memo, setOptions, useKubb, useOptions } from './composables.ts'
import { checkCompatibility, checkDependencies, defineExtension, resolveMeta } from './extension.ts'
import type { Parser } from './parser.ts'
import { definePlugin } from './plugin.ts'
import type { KubbPluginSetupContext, PluginType } from './plugin.ts'
import { Diagnostics } from './diagnostics.ts'
import { Hookable } from './hookable.ts'
import { Driver } from './driver.ts'
import { memoryStorage } from './storages/memoryStorage.ts'
import type { Config, KubbHooks } from './types.ts'

function makeConfig(overrides: Partial<Config> = {}): Config {
  return {
    root: '.',
    input: './petStore.yaml',
    output: { path: './gen' },
    parsers: [],
    adapter: createMockedAdapter(),
    plugins: [],
    storage: memoryStorage(),
    ...overrides,
  }
}

/**
 * A driver with its setup hooks already run, so `kubb:plugin:setup` side effects can be observed
 * without a full build.
 */
async function setupDriver(plugins: Config['plugins'], hooks = new Hookable<KubbHooks>()): Promise<Driver> {
  const driver = new Driver(makeConfig({ plugins }), { hooks })
  await driver.setup()
  await driver.setupHooks()
  return driver
}

describe('resolveMeta', () => {
  it('returns meta, or { name } for an extension that only sets name', () => {
    expect(resolveMeta({ meta: { name: 'plugin-a' } })).toEqual({ name: 'plugin-a' })
    expect(resolveMeta({ name: 'plugin-b' })).toEqual({ name: 'plugin-b' })
  })

  it('throws KUBB_INVALID_PLUGIN_OPTIONS when there is neither', () => {
    expect(() => resolveMeta({})).toThrow(expect.objectContaining({ diagnostic: expect.objectContaining({ code: Diagnostics.code.invalidPluginOptions }) }))
  })
})

describe('checkCompatibility', () => {
  it('passes when no range is set or the running versions match', () => {
    expect(() => checkCompatibility({ name: 'plugin-a' })).not.toThrow()
    expect(() => checkCompatibility({ name: 'plugin-a', compatibility: { kubb: `>=${version}`, node: '>=18' } })).not.toThrow()
  })

  it('throws KUBB_INCOMPATIBLE_EXTENSION for a Kubb range the running core does not satisfy', () => {
    expect(() => checkCompatibility({ name: 'plugin-a', compatibility: { kubb: '>=99' } })).toThrow(
      expect.objectContaining({
        diagnostic: expect.objectContaining({
          code: Diagnostics.code.incompatibleExtension,
          plugin: 'plugin-a',
          message: `"plugin-a" requires Kubb >=99, but ${version} is running.`,
        }),
      }),
    )
  })

  it('skips the Kubb range on a canary build', async () => {
    vi.resetModules()
    vi.doMock('../package.json', () => ({ version: '0.0.0-canary-20261024172631' }))
    const { checkCompatibility: checkCanary } = await import('./extension.ts')

    expect(() => checkCanary({ name: 'plugin-a', compatibility: { kubb: '>=5.8.3' } })).not.toThrow()
    vi.doUnmock('../package.json')
  })

  it('throws KUBB_INCOMPATIBLE_EXTENSION for a Node.js range the running process does not satisfy', () => {
    expect(() => checkCompatibility({ name: 'plugin-a', compatibility: { node: '<1' } })).toThrow(
      expect.objectContaining({ diagnostic: expect.objectContaining({ code: Diagnostics.code.incompatibleExtension }) }),
    )
  })
})

describe('checkDependencies', () => {
  const plugins = new Map([
    ['plugin-versioned', { meta: { name: 'plugin-versioned', version: '2.1.0' } }],
    ['plugin-unversioned', {}],
  ])

  it('ignores the array form, even for a missing plugin', () => {
    expect(() => checkDependencies({ name: 'plugin-a', dependencies: ['plugin-missing'], plugins })).not.toThrow()
  })

  it('passes for an in-range version, an unversioned dependency, and a missing optional one', () => {
    const dependencies = {
      'plugin-versioned': { version: '^2.0.0' },
      'plugin-unversioned': { version: '^9.0.0' },
      'plugin-missing': { optional: true },
    }

    expect(() => checkDependencies({ name: 'plugin-a', dependencies, plugins })).not.toThrow()
  })

  it('throws KUBB_INCOMPATIBLE_DEPENDENCY for an out-of-range version, also when optional', () => {
    expect(() => checkDependencies({ name: 'plugin-a', dependencies: { 'plugin-versioned': { version: '^3.0.0', optional: true } }, plugins })).toThrow(
      expect.objectContaining({ diagnostic: expect.objectContaining({ code: Diagnostics.code.incompatibleDependency, plugin: 'plugin-a' }) }),
    )
  })
})

describe('defineExtension plugin', () => {
  type ObjectPlugin = PluginType<'plugin-object', { tag?: string }, { tag: string }>

  it('returns a factory with kind and meta statics that keeps the raw options on the plugin', () => {
    const meta = { name: 'plugin-object', version: '1.0.0' } as const
    const factory = defineExtension<ObjectPlugin>({
      kind: 'plugin',
      meta,
      setup(options) {
        this.setOptions({ tag: options.tag ?? 'all' })
      },
    })
    const plugin = factory({ tag: 'pets' })

    expect(factory.kind).toBe('plugin')
    expect(factory.meta).toBe(meta)
    expect(plugin).toMatchObject({ name: 'plugin-object', meta, options: { tag: 'pets' }, hooks: {} })
    expect(factory().options).toStrictEqual({})
  })

  it('stores what setOptions sets in setup as the resolved options, then runs kubb:plugin:setup', async () => {
    const order: Array<string> = []
    const plugin = defineExtension<ObjectPlugin>({
      kind: 'plugin',
      meta: { name: 'plugin-object' },
      setup(options, kubb) {
        order.push('setup')
        expect(kubb.options).toBe(options)
        kubb.setOptions({ tag: options.tag ?? 'all' })
      },
      hooks: {
        'kubb:plugin:setup'() {
          order.push('hook')
        },
      },
    })()

    const driver = await setupDriver([plugin])
    const normalized = driver.plugins.get('plugin-object')

    expect(order).toStrictEqual(['setup', 'hook'])
    expect(normalized?.options).toMatchObject({ tag: 'all', output: { path: '.', mode: 'directory' }, exclude: [], override: [] })
    expect(plugin.options).toStrictEqual({})
  })

  it('keeps the user options when setup sets none', async () => {
    const plugin = defineExtension<ObjectPlugin>({
      kind: 'plugin',
      meta: { name: 'plugin-object' },
      setup() {
        memo.set('plugin-object:ready', true)
      },
    })({ tag: 'pets' })

    const driver = await setupDriver([plugin])

    expect(driver.memo.get('plugin-object:ready')).toBe(true)
    expect(driver.plugins.get('plugin-object')?.options).toMatchObject({ tag: 'pets' })
  })

  it('fills in the options before the next setup when setup sets none', async () => {
    const seen: Array<unknown> = []
    const base = defineExtension({ kind: 'plugin', meta: { name: 'plugin-base' }, setup() {} })({ output: { path: 'base' } })
    const dependent = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-dependent' },
      setup() {
        seen.push(this.requirePlugin('plugin-base').options)
      },
    })()

    await setupDriver([base, dependent])

    expect(seen).toStrictEqual([{ output: { path: 'base', mode: 'directory' }, exclude: [], override: [] }])
  })

  it.each([
    { name: 'a value', setup: () => ({ tag: 'all' }) },
    { name: 'a promise', setup: async () => ({ tag: 'all' }) },
  ])('still applies the options setup returns as $name', async ({ setup }) => {
    const plugin = defineExtension<ObjectPlugin>({ kind: 'plugin', meta: { name: 'plugin-object' }, setup })()

    const driver = await setupDriver([plugin])

    expect(driver.plugins.get('plugin-object')?.options).toMatchObject({ tag: 'all', output: { path: '.', mode: 'directory' } })
  })

  it('rejects a returned value that is not the resolved options in the types', () => {
    // @ts-expect-error `tag` is a string.
    defineExtension<ObjectPlugin>({ kind: 'plugin', meta: { name: 'plugin-object' }, setup: () => ({ tag: 1 }) })
  })

  it('runs composables inside setup, also after an await', async () => {
    const plugin = defineExtension<ObjectPlugin>({
      kind: 'plugin',
      meta: { name: 'plugin-object' },
      async setup(options) {
        await Promise.resolve()
        memo.set('plugin-object:ready', true)
        setOptions({ tag: useKubb<KubbPluginSetupContext<ObjectPlugin>>().options.tag ?? options.tag ?? 'all' })
      },
    })({ tag: 'pets' })

    const driver = await setupDriver([plugin])

    expect(driver.memo.get('plugin-object:ready')).toBe(true)
    expect(driver.plugins.get('plugin-object')?.options).toMatchObject({ tag: 'pets' })
  })

  it('orders plugins by a dependencies record, resolving the function form from the options', async () => {
    const base = defineExtension({ kind: 'plugin', meta: { name: 'plugin-base' } })()
    const dependent = defineExtension<ObjectPlugin>({
      kind: 'plugin',
      meta: { name: 'plugin-object' },
      dependencies: (options) => ({ [options.tag ?? 'plugin-none']: {} }),
    })({ tag: 'plugin-base' })

    const driver = await setupDriver([dependent, base])

    expect([...driver.plugins.keys()]).toStrictEqual(['plugin-base', 'plugin-object'])
    expect(driver.plugins.get('plugin-object')?.dependencies).toStrictEqual({ 'plugin-base': {} })
  })

  it('throws KUBB_MISSING_DEPENDENCY for a missing required dependency and skips an optional one', async () => {
    const required = defineExtension({ kind: 'plugin', meta: { name: 'plugin-dependent' }, dependencies: { 'plugin-missing': {} } })()
    const optional = defineExtension({ kind: 'plugin', meta: { name: 'plugin-dependent' }, dependencies: { 'plugin-missing': { optional: true } } })()

    await expect(setupDriver([required])).rejects.toMatchObject({
      diagnostic: { code: Diagnostics.code.missingDependency, plugin: 'plugin-dependent' },
    })
    await expect(setupDriver([optional])).resolves.toBeInstanceOf(Driver)
  })
})

const parserJson = defineExtension<{ pretty?: boolean }, object, string>({
  kind: 'parser',
  meta: { name: 'json', version: '1.0.0' },
  setup({ pretty = false }) {
    this.setOptions({ pretty })
  },
  match: (file) => file.extname === '.json',
  parse(_file, { options }) {
    return this.print(options.pretty ? 'pretty' : 'compact')
  },
  print: (...nodes) => nodes.join('\n'),
})

describe('defineExtension parser', () => {
  it('returns a factory with kind and meta statics that passes the options setup sets to parse', () => {
    const parser = parserJson({ pretty: true })

    expect(parserJson.kind).toBe('parser')
    expect(parserJson.meta).toStrictEqual({ name: 'json', version: '1.0.0' })
    expect(parser).toMatchObject({ name: 'json', meta: { name: 'json' } })
    expect(parser.parse({} as never)).toBe('pretty')
    expect(parserJson().parse({} as never)).toBe('compact')
    expect(parser.options).toStrictEqual({ pretty: true })
    expectTypeOf(parser).toEqualTypeOf<Parser<object, string, { pretty?: boolean }>>()
  })

  it('passes the user options to parse when setup sets none', () => {
    const setup = vi.fn()
    const parser = defineExtension({
      kind: 'parser',
      meta: { name: 'text' },
      setup,
      match: (file) => file.extname === '.txt',
      parse: (_file, { options }: { options: { separator?: string } }) => options.separator ?? 'none',
      print: (...nodes) => nodes.join('\n'),
    })({ separator: ', ' })

    expect(parser.parse({} as never)).toBe(', ')
    expect(setup).toHaveBeenCalledExactlyOnceWith({ separator: ', ' }, expect.objectContaining({ options: { separator: ', ' } }))
  })

  it('still passes the options setup returns to parse', () => {
    const parser = defineExtension<{ separator?: string }, object, string, { separator: string }>({
      kind: 'parser',
      meta: { name: 'text' },
      setup: ({ separator = '|' }) => ({ separator }),
      match: () => true,
      parse: (_file, { options }) => options.separator,
      print: (...nodes) => nodes.join('\n'),
    })()

    expect(parser.parse({} as never)).toBe('|')
  })

  it('passes the same context to a parser setup as this, kubb and the composables', () => {
    const seen: Array<boolean> = []
    const parser = defineExtension<{ separator?: string }, object, string, { separator: string }>({
      kind: 'parser',
      meta: { name: 'text' },
      setup(options, kubb) {
        seen.push(this === kubb, useOptions() === options)
        setOptions({ separator: options.separator ?? '|' })
      },
      match: (file) => file.extname === '.txt',
      parse: (_file, { options }) => options.separator,
      print: (...nodes) => nodes.join('\n'),
    })()

    expect(seen).toStrictEqual([true, true])
    expect(parser.parse({} as never)).toBe('|')
  })

  it('throws KUBB_INCOMPATIBLE_EXTENSION from Driver.setup when a parser requires a newer Kubb', async () => {
    const future = defineExtension({
      kind: 'parser',
      meta: { name: 'future', compatibility: { kubb: '>=99' } },
      match: () => false,
      parse: () => '',
      print: () => '',
    })
    const driver = new Driver(makeConfig({ parsers: [future()] }), { hooks: new Hookable<KubbHooks>() })

    const { diagnostic } = await driver.setup().catch((error) => error)

    expect(diagnostic).toMatchObject({ code: Diagnostics.code.incompatibleExtension })
    expect(diagnostic).not.toHaveProperty('plugin')
  })
})

describe('definePlugin', () => {
  it('returns the same factory as defineExtension', () => {
    const plugin = definePlugin({ meta: { name: 'plugin-text' } })

    expect(plugin.kind).toBe('plugin')
    expect(plugin().meta).toStrictEqual(defineExtension({ kind: 'plugin', meta: { name: 'plugin-text' } })().meta)
  })
})
