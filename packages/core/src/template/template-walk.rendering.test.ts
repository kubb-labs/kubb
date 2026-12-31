import { ast, type FileNode, type OperationNode, type SchemaNode } from '@kubb/ast'
import type { Macro } from '@kubb/ast'
import { Generation, createMockedAdapter, readResolver } from '@kubb/core/mocks'
import { describe, expect, it, test, vi } from 'vitest'
import type { Config } from '../config/config.ts'
import { defineExtension } from '../plugin/extension.ts'
import type { Plugin, Template, TemplateContext } from '../plugin/plugin.ts'
import type { PluginParts } from '../plugin/plugin-setup.ts'
import { Resolver } from '../resolver/resolver.ts'

type TestPlugin = { name: string; options?: object; parts?: Partial<PluginParts> }

function toPlugin({ name, options = {}, parts }: TestPlugin): Plugin {
  return defineExtension({ kind: 'plugin', meta: { name }, setup: (userOptions) => ({ ...parts, options: userOptions }) })(options)
}

function makeConfig({ plugins = [], ...overrides }: Partial<Omit<Config, 'plugins'>> & { plugins?: Array<TestPlugin> } = {}): Config {
  return {
    root: '.',
    input: './petStore.yaml',
    output: { path: './gen', write: false },
    adapter: createMockedAdapter(),
    ...overrides,
    plugins: plugins.map(toPlugin),
  }
}

function makeGeneration(config: Config): Generation {
  return new Generation(config)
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
    const generation = makeGeneration(makeConfig({ adapter: inputAdapter(), plugins: [plugin] }))
    try {
      generation.resolve()
      const { diagnostics } = await generation.runPasses()
      expect(diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([])
    } finally {
      generation.dispose()
    }
  }
  expect(names).toEqual(Array.from({ length: generatesSchemas ? 8 : 4 }, () => (generatesSchemas ? 'ApiStore2' : 'ApiStore')))
})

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
  const generation = makeGeneration(makeConfig({ adapter: inputAdapter(), plugins: [plugin] }))
  try {
    generation.resolve()
    const { diagnostics } = await generation.runPasses()
    expect(diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([])
    expect(emittedSchemas).toEqual(schemas)
    expect(new Set(inlineNames)).toEqual(new Set([expected]))
    expect(schemaMacro.mock.calls.map(([node]) => node.name)).toEqual(['Pet', 'Store'])
  } finally {
    generation.dispose()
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
  const generation = makeGeneration(makeConfig({ adapter: inputAdapter(), plugins: [plugin] }))
  try {
    generation.resolve()
    const { diagnostics } = await generation.runPasses()
    expect(generation.fileManager.files.map((file) => file.baseName)).toEqual(['Pet.ts'])
    expect(diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toMatchObject([
      { message: 'While generating schema "Store": Cannot prepare Store' },
    ])
  } finally {
    generation.dispose()
  }
})

test('links each source without a pointer to the node its file was generated from, and leaves the template result unchanged', async () => {
  const source = (name: string, pointer?: string) => ast.factory.createSource({ name, pointer, nodes: [] })
  const file = ast.factory.createFile({
    baseName: 'Pet.ts',
    path: '/out/Pet.ts',
    sources: [source('Pet'), source('PetStatus', '#/components/schemas/Pet/properties/status')],
  })
  const plugin: TestPlugin = { name: 'pointers', parts: { templates: [{ kind: 'Schema', render: (node) => (node.name === 'Pet' ? file : null) }] } }
  const generation = makeGeneration(makeConfig({ adapter: inputAdapter(), plugins: [plugin] }))
  try {
    generation.resolve()
    await generation.runPasses()
    expect(generation.fileManager.get('/out/Pet.ts')?.sources.map(({ pointer }) => pointer)).toStrictEqual([
      '#/components/schemas/Pet',
      '#/components/schemas/Pet/properties/status',
    ])
    expect(file.sources[0]?.pointer).toBeUndefined()
  } finally {
    generation.dispose()
  }
})

describe('build template rendering', () => {
  it('runs added macros in order, isolated per plugin, before the templates see a node', async () => {
    const seen: Array<{ plugin: string; name: string | null | undefined }> = []
    const rename = (suffix: string): Macro => ({ name: suffix, schema: (node: SchemaNode) => ({ ...node, name: `${node.name}${suffix}` }) })
    const record: Template = {
      kind: 'Schema',
      render(node, ctx) {
        seen.push({ plugin: ctx.plugin.name, name: node.name })
        return null
      },
    }
    const macroPlugin = (name: string, macros: Array<Macro>): TestPlugin => ({ name, parts: { macros, templates: [record] } })
    const generation = makeGeneration(
      makeConfig({ adapter: inputAdapter(), plugins: [macroPlugin('pluginA', [rename('-1'), rename('-2')]), macroPlugin('pluginB', [])] }),
    )
    generation.resolve()

    await generation.runPasses()

    expect(seen.filter((entry) => entry.name?.startsWith('Pet'))).toStrictEqual([
      { plugin: 'pluginA', name: 'Pet-1-2' },
      { plugin: 'pluginB', name: 'Pet' },
    ])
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
    const boomGeneration = makeGeneration(makeConfig({ adapter: inputAdapter(), plugins: [boomPlugin] }))
    boomGeneration.resolve()

    const { diagnostics } = await boomGeneration.runPasses()

    expect(diagnostics.find((diagnostic) => diagnostic.severity === 'error')).toMatchObject({
      code: 'KUBB_PLUGIN_FAILED',
      message: 'While generating operation "listPets" (GET /pets): x is undefined',
      location: { kind: 'operation', pointer: '#/paths/~1pets/get' },
    })
  })

  it('places a shared schema under shared.path through every plugin resolver, a custom one included', async () => {
    const plugins: Array<TestPlugin> = [
      { name: 'types', options: { output: { path: 'types' } } },
      { name: 'zod', options: { output: { path: 'zod' } }, parts: { resolver: { name: (name: string) => `${name}Schema` } } },
    ]
    const sharedGeneration = new Generation(
      makeConfig({ root: '/project', adapter: inputAdapter(), plugins, output: { path: './gen/animals', write: false }, shared: { path: './gen/common' } }),
      { sharedSchemas: { names: ['Pet'], clean: false, written: new Map() } },
    )
    sharedGeneration.resolve()
    await sharedGeneration.runPasses()

    const file = (pluginName: string, name: string) =>
      readResolver({ build: sharedGeneration, name: pluginName, requirePlugin: sharedGeneration.requirePlugin }).file({
        name,
        extname: '.ts',
        root: '/project/gen/animals',
        output: sharedGeneration.plugins.get(pluginName)!.options.output,
      }).path
    expect(file('types', 'Pet')).toBe('/project/gen/common/types/pet.ts')
    expect(file('zod', 'Pet')).toBe('/project/gen/common/zod/pet.ts')
    expect(file('types', 'Store')).toBe('/project/gen/animals/types/store.ts')
  })
})
