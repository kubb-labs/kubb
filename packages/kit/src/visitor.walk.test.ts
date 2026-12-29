import { ast, type FileNode, type OperationNode, type SchemaNode } from '@kubb/ast'
import type { Macro } from '@kubb/ast'
import { type Config, type ExtensionMeta, Hookable, Driver, type KubbHooks, memoryStorage, type Plugin } from '@kubb/core'
import { createMockedAdapter } from '@kubb/core/mocks'
import { afterEach, beforeEach, describe, expect, it, test, vi } from 'vitest'
import { readResolver } from './resolver/registry.ts'
import { defineExtension } from './extension.ts'
import { defineResolver, Resolver } from './resolver/resolver.ts'
import type { PluginParts } from './setup.ts'
import type { Template, TemplateContext } from './types.ts'

type TestPlugin = { hooks?: Plugin['hooks']; name: string; meta?: ExtensionMeta; options?: object; parts?: Partial<PluginParts> }

// Runs each plain test plugin through kit's `defineExtension`, so it gets kit's visitor.
function kit({ name, meta = { name }, hooks, options = {}, parts }: TestPlugin): Plugin {
  return defineExtension({ kind: 'plugin', meta, hooks, setup: (userOptions) => ({ ...parts, options: userOptions }) })(options)
}

function makeConfig({ plugins = [], ...overrides }: Partial<Omit<Config, 'plugins'>> & { plugins?: Array<TestPlugin> } = {}): Config {
  return {
    root: '.',
    input: './petStore.yaml',
    output: { path: './gen' },
    parsers: [],
    adapter: createMockedAdapter(),
    storage: memoryStorage(),
    ...overrides,
    plugins: plugins.map(kit),
  }
}

function makeDriver(config: Config, hooks = new Hookable<KubbHooks>()): Driver {
  return new Driver(config, { hooks })
}

function fileNode(path: string): FileNode {
  return ast.factory.createFile({ baseName: path.split('/').at(-1) as `${string}.${string}`, path })
}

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

test.each([false, true])('reserves component names only for schema-generating plugins (%s)', async (generatesSchemas) => {
  const names: Array<string> = []
  const base = new Resolver({ pluginName: 'names', name: (name) => `Api${name}` })
  const render = (_node: unknown, { resolver }: TemplateContext) => {
    names.push(resolver.resolveName({ key: 'inline', name: 'ApiStore' }))
    return null
  }
  const plugin: TestPlugin = {
    name: 'names',
    parts: { resolver: base, templates: [generatesSchemas && { kind: 'Schema', render }, { kind: 'Operation', render }] },
  }

  for (let run = 0; run < 2; run++) {
    const driver = makeDriver(makeConfig({ adapter: inputAdapter(), plugins: [plugin] }))
    try {
      await driver.setup()
      const { diagnostics } = await driver.run()
      expect(diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([])
    } finally {
      driver.dispose()
    }
  }
  expect(names).toEqual(Array.from({ length: generatesSchemas ? 8 : 4 }, () => (generatesSchemas ? 'ApiStore2' : 'ApiStore')))
})

type Recorder = {
  schema: Array<{ plugin: string; name: string | null | undefined }>
  operation: Array<{ plugin: string; id: string }>
  operations: Array<{ plugin: string; ids: Array<string> }>
  pairs: Array<{ template: string; ctx: string }>
}

test.each([
  { label: 'renamed', rename: 'StoreRenamed', options: {}, preferred: 'ApiStoreRenamed', expected: 'ApiStoreRenamed2', schemas: ['ApiPet', 'ApiStoreRenamed'] },
  {
    label: 'excluded',
    rename: null,
    options: { exclude: [{ type: 'schemaName' as const, pattern: '^Store$' }] },
    preferred: 'ApiStore',
    expected: 'ApiStore',
    schemas: ['ApiPet'],
  },
  {
    label: 'not included',
    rename: null,
    options: { include: [{ type: 'schemaName' as const, pattern: '^Pet$' }] },
    preferred: 'ApiStore',
    expected: 'ApiStore',
    schemas: ['ApiPet'],
  },
  {
    label: 'unreachable from included operations',
    rename: null,
    options: { include: [{ type: 'operationId' as const, pattern: '^getPet$' }] },
    preferred: 'ApiStore',
    expected: 'ApiStore',
    schemas: [],
  },
])('reserves prepared schema names when a component is $label', async ({ rename, options, preferred, expected, schemas }) => {
  const emittedSchemas: Array<string> = []
  const inlineNames: Array<string> = []
  const schemaMacro = vi.fn((node: SchemaNode) => (node.name === 'Store' && rename ? { ...node, name: rename } : undefined))
  const plugin: TestPlugin = {
    name: 'names',
    options,
    parts: {
      resolver: new Resolver({ pluginName: 'names', name: (name) => `Api${name}` }),
      macros: [{ name: 'rename', schema: schemaMacro }],
      templates: [
        {
          kind: 'Schema',
          render(node, { resolver }) {
            inlineNames.push(resolver.resolveName({ key: 'inline', name: preferred }))
            emittedSchemas.push(resolver.name(node.name!))
            return null
          },
        },
        {
          kind: 'Operation',
          render(_node, { resolver }) {
            inlineNames.push(resolver.resolveName({ key: 'inline', name: preferred }))
            return null
          },
        },
      ],
    },
  }
  const driver = makeDriver(makeConfig({ adapter: inputAdapter(), plugins: [plugin] }))
  try {
    await driver.setup()
    const { diagnostics } = await driver.run()
    expect(diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([])
    expect(emittedSchemas).toEqual(schemas)
    expect(new Set(inlineNames)).toEqual(new Set([expected]))
    expect(schemaMacro.mock.calls.map(([node]) => node.name)).toEqual(['Pet', 'Store'])
  } finally {
    driver.dispose()
  }
})

test('preserves earlier schema output when preparation of a later schema fails', async () => {
  const plugin: TestPlugin = {
    name: 'names',
    parts: {
      macros: [
        {
          name: 'fail-store',
          schema(node) {
            if (node.name === 'Store') throw new Error('Cannot prepare Store')
          },
        },
      ],
      templates: [{ kind: 'Schema', render: (node) => fileNode(`${node.name}.ts`) }],
    },
  }
  const driver = makeDriver(makeConfig({ adapter: inputAdapter(), plugins: [plugin] }))
  try {
    await driver.setup()
    const { diagnostics } = await driver.run()
    expect(driver.fileManager.files.map((file) => file.baseName)).toEqual(['Pet.ts'])
    expect(diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toMatchObject([
      { message: 'While generating schema "Store": Cannot prepare Store' },
    ])
  } finally {
    driver.dispose()
  }
})

// Templates that record every call and emit one file per node, prefixed by plugin name so the
// produced file set proves which plugin's template ran for which node.
function recordingTemplates(pluginName: string, rec: Recorder): Array<Template> {
  return [
    {
      kind: 'Schema',
      render(node, ctx) {
        rec.schema.push({ plugin: ctx.plugin.name, name: node.name })
        rec.pairs.push({ template: pluginName, ctx: ctx.plugin.name })
        return [fileNode(`${pluginName}/schema-${node.name}.ts`)]
      },
    },
    {
      kind: 'Operation',
      render(node, ctx) {
        rec.operation.push({ plugin: ctx.plugin.name, id: node.operationId })
        rec.pairs.push({ template: pluginName, ctx: ctx.plugin.name })
        return [fileNode(`${pluginName}/op-${node.operationId}.ts`)]
      },
    },
    {
      kind: 'Operations',
      render({ operations }, ctx) {
        rec.operations.push({ plugin: ctx.plugin.name, ids: operations.map((node) => node.operationId) })
        rec.pairs.push({ template: pluginName, ctx: ctx.plugin.name })
        return [fileNode(`${pluginName}/operations.ts`)]
      },
    },
  ]
}

function makePlugin(name: string, rec: Recorder): TestPlugin {
  return { name, parts: { templates: recordingTemplates(name, rec) } }
}

test('runs the visit hooks of a kit plugin in order, each with the same context', async () => {
  const seen: Array<string> = []
  const contexts = new Set<unknown>()
  const record = (hook: string, ctx: unknown) => {
    seen.push(hook)
    contexts.add(ctx)
  }
  const plugin: TestPlugin = {
    name: 'a',
    hooks: {
      'kubb:plugin:visit:start': (ctx) => record('start', ctx),
      'kubb:plugin:visit:schema': (_node, ctx) => record('schema', ctx),
      'kubb:plugin:visit:operation': (_node, ctx) => record('operation', ctx),
      'kubb:plugin:visit:end': (ctx) => record('end', ctx),
    },
  }
  const driver = makeDriver(makeConfig({ adapter: inputAdapter(), plugins: [plugin] }))
  await driver.setup()

  const { diagnostics } = await driver.run()

  expect(diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toStrictEqual([])
  expect(seen).toStrictEqual(['start', 'schema', 'schema', 'operation', 'operation', 'end'])
  expect(contexts.size).toBe(1)
})

describe('Driver template dispatch', () => {
  let rec: Recorder
  let driver: Driver
  let hooks: Hookable<KubbHooks>

  const build = async () => {
    rec = { schema: [], operation: [], operations: [], pairs: [] }
    hooks = new Hookable<KubbHooks>()
    driver = makeDriver(makeConfig({ adapter: inputAdapter(), plugins: [makePlugin('pluginA', rec), makePlugin('pluginB', rec)] }), hooks)
    await driver.setup()
  }

  beforeEach(build)
  afterEach(() => hooks.removeAllHooks())

  it('walks each node once, fans it out to every plugin in order, and collects one file per template', async () => {
    await driver.run()

    // Node-outer: each schema is visited once, both plugins run before the next schema.
    expect(rec.schema).toStrictEqual([
      { plugin: 'pluginA', name: 'Pet' },
      { plugin: 'pluginB', name: 'Pet' },
      { plugin: 'pluginA', name: 'Store' },
      { plugin: 'pluginB', name: 'Store' },
    ])
    expect(rec.operation).toStrictEqual([
      { plugin: 'pluginA', id: 'getPet' },
      { plugin: 'pluginB', id: 'getPet' },
      { plugin: 'pluginA', id: 'listPets' },
      { plugin: 'pluginB', id: 'listPets' },
    ])
    // The batch still fires once per plugin, in plugin order, after the operation walk.
    expect(rec.operations).toStrictEqual([
      { plugin: 'pluginA', ids: ['getPet', 'listPets'] },
      { plugin: 'pluginB', ids: ['getPet', 'listPets'] },
    ])
    expect(rec.pairs).toStrictEqual([
      { template: 'pluginA', ctx: 'pluginA' },
      { template: 'pluginB', ctx: 'pluginB' },
      { template: 'pluginA', ctx: 'pluginA' },
      { template: 'pluginB', ctx: 'pluginB' },
      { template: 'pluginA', ctx: 'pluginA' },
      { template: 'pluginB', ctx: 'pluginB' },
      { template: 'pluginA', ctx: 'pluginA' },
      { template: 'pluginB', ctx: 'pluginB' },
      { template: 'pluginA', ctx: 'pluginA' },
      { template: 'pluginB', ctx: 'pluginB' },
    ])
    expect(driver.fileManager.files.map((file) => file.path).sort()).toStrictEqual([
      'pluginA/op-getPet.ts',
      'pluginA/op-listPets.ts',
      'pluginA/operations.ts',
      'pluginA/schema-Pet.ts',
      'pluginA/schema-Store.ts',
      'pluginB/op-getPet.ts',
      'pluginB/op-listPets.ts',
      'pluginB/operations.ts',
      'pluginB/schema-Pet.ts',
      'pluginB/schema-Store.ts',
    ])
  })

  it('emits the public generate hooks to external listeners, once per plugin-node pair', async () => {
    const onSchema = vi.fn()
    const onOperation = vi.fn()
    const onOperations = vi.fn()
    hooks.hook('kubb:generate:schema', onSchema)
    hooks.hook('kubb:generate:operation', onOperation)
    hooks.hook('kubb:generate:operations', onOperations)

    await driver.run()

    expect(onSchema).toHaveBeenCalledTimes(4)
    expect(onOperation).toHaveBeenCalledTimes(4)
    expect(onOperations).toHaveBeenCalledTimes(2)
  })

  it('runs added macros in order, isolated per plugin, before the templates see a node', async () => {
    rec = { schema: [], operation: [], operations: [], pairs: [] }
    const rename = (suffix: string): Macro => ({ name: suffix, schema: (node: SchemaNode) => ({ ...node, name: `${node.name}${suffix}` }) })
    const macroPlugin = (name: string, macros: Array<Macro>): TestPlugin => ({ name, parts: { macros, templates: recordingTemplates(name, rec) } })
    driver = makeDriver(
      makeConfig({ adapter: inputAdapter(), plugins: [macroPlugin('pluginA', [rename('-1'), rename('-2')]), macroPlugin('pluginB', [])] }),
      hooks,
    )
    await driver.setup()

    await driver.run()

    expect(rec.schema.filter((entry) => entry.name?.startsWith('Pet'))).toStrictEqual([
      { plugin: 'pluginA', name: 'Pet-1-2' },
      { plugin: 'pluginB', name: 'Pet' },
    ])
  })

  it('stops a throwing plugin without aborting the rest', async () => {
    rec = { schema: [], operation: [], operations: [], pairs: [] }
    const boomPlugin: TestPlugin = {
      name: 'boom',
      meta: { name: 'boom', issues: 'https://github.com/example/boom/issues' },
      parts: {
        templates: [
          {
            kind: 'Schema',
            render() {
              throw new Error('boom in schema')
            },
          },
        ],
      },
    }
    const boomDriver = makeDriver(makeConfig({ adapter: inputAdapter(), plugins: [boomPlugin, makePlugin('after', rec)] }))
    await boomDriver.setup()

    const { diagnostics } = await boomDriver.run()

    // The plugin after the failing one still runs every node.
    expect(rec.schema.map((entry) => entry.name)).toStrictEqual(['Pet', 'Store'])
    expect(diagnostics.find((diagnostic) => 'plugin' in diagnostic && diagnostic.plugin === 'boom' && diagnostic.severity === 'error')).toMatchObject({
      code: 'KUBB_PLUGIN_FAILED',
      message: 'While generating schema "Pet": boom in schema',
      location: { kind: 'schema', pointer: '#/components/schemas/Pet' },
      issues: 'https://github.com/example/boom/issues',
    })
  })

  it('names the operation a template crashed on, with the pointer the adapter set', async () => {
    const boomPlugin: TestPlugin = {
      name: 'boom',
      parts: {
        templates: [
          {
            kind: 'Operation',
            render(node) {
              if (node.operationId === 'listPets') throw new TypeError('x is undefined')
              return []
            },
          },
        ],
      },
    }
    const boomDriver = makeDriver(makeConfig({ adapter: inputAdapter(), plugins: [boomPlugin] }))
    await boomDriver.setup()

    const { diagnostics } = await boomDriver.run()

    expect(diagnostics.find((diagnostic) => diagnostic.severity === 'error')).toMatchObject({
      code: 'KUBB_PLUGIN_FAILED',
      message: 'While generating operation "listPets" (GET /pets): x is undefined',
      location: { kind: 'operation', pointer: '#/paths/~1pets/get' },
    })
  })

  it('shares ctx.memo across plugins, so a node-named key is computed once per node', async () => {
    const seen: Array<{ plugin: string; node: string; token: number }> = []
    let counter = 0
    const cachePlugin = (name: string): TestPlugin => ({
      name,
      parts: {
        templates: [
          {
            kind: 'Schema',
            render(node, ctx) {
              // The first plugin to reach a node fills the token, and the rest read the same value.
              const token = ctx.memo(`token:${node.name}`, () => ++counter)
              seen.push({ plugin: ctx.plugin.name, node: node.name!, token })
              return null
            },
          },
        ],
      },
    })

    const cacheDriver = makeDriver(makeConfig({ adapter: inputAdapter(), plugins: [cachePlugin('one'), cachePlugin('two')] }))
    await cacheDriver.setup()
    await cacheDriver.run()

    expect(seen).toStrictEqual([
      { plugin: 'one', node: 'Pet', token: 1 },
      { plugin: 'two', node: 'Pet', token: 1 },
      { plugin: 'one', node: 'Store', token: 2 },
      { plugin: 'two', node: 'Store', token: 2 },
    ])
  })

  it('places a shared schema under shared.path through every plugin resolver, a custom one included', async () => {
    const plugins: Array<TestPlugin> = [
      { name: 'types', options: { output: { path: 'types' } } },
      { name: 'zod', options: { output: { path: 'zod' } }, parts: { resolver: { name: (name: string) => `${name}Schema` } } },
    ]
    const sharedDriver = new Driver(
      makeConfig({ root: '/project', adapter: inputAdapter(), plugins, output: { path: './gen/animals' }, shared: { path: './gen/common' } }),
      { hooks: new Hookable<KubbHooks>(), sharedSchemas: { names: ['Pet'], clean: false, written: new Map() } },
    )
    await sharedDriver.setup()
    await sharedDriver.run()

    const file = (pluginName: string, name: string) =>
      readResolver({ name: pluginName, memo: sharedDriver.memo }).file({
        name,
        extname: '.ts',
        root: '/project/gen/animals',
        output: sharedDriver.plugins.get(pluginName)!.options.output,
      }).path
    expect(file('types', 'Pet')).toBe('/project/gen/common/types/pet.ts')
    expect(file('zod', 'Pet')).toBe('/project/gen/common/zod/pet.ts')
    expect(file('types', 'Store')).toBe('/project/gen/animals/types/store.ts')
  })

  it('merges resolver parts left to right, so a later part wins per method and keeps the other methods', () => {
    const parts = [
      defineResolver({ name: (name: string) => `${name}Schema`, extra: { a: () => 'a', b: () => 'b' } }),
      defineResolver({ extra: { b: () => 'B' } }),
    ]
    const resolver = Resolver.merge(new Resolver({ pluginName: 'parts' }), ...(parts as Array<object>)) as Resolver & { extra: { a(): string; b(): string } }

    expect(resolver.name('pet')).toBe('petSchema')
    expect([resolver.extra.a(), resolver.extra.b()]).toStrictEqual(['a', 'B'])
  })
})

test('keeps one resolver for the walk when a visit hook replaces it in memo', async () => {
  const seen: Array<Resolver> = []
  const plugin: TestPlugin = {
    name: 'swap',
    parts: {
      templates: [
        {
          kind: 'Schema',
          render(_node, ctx) {
            seen.push(ctx.resolver)
            return []
          },
        },
      ],
    },
    hooks: {
      'kubb:plugin:visit:start'(ctx) {
        ctx.memo.set('swap:resolver', new Resolver({ pluginName: 'swap' }))
      },
    },
  }
  const driver = makeDriver(makeConfig({ adapter: inputAdapter(), plugins: [plugin] }))
  await driver.setup()

  await driver.run()

  expect(seen).toHaveLength(2)
  expect(new Set(seen).size).toBe(1)
  expect(seen[0]).not.toBe(readResolver({ name: 'swap', memo: driver.memo }))
})
