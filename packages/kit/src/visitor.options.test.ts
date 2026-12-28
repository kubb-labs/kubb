import { ast, type OperationNode, type SchemaNode } from '@kubb/ast'
import { type Config, createKubb, Hookable, type KubbHooks, memoryStorage, type Plugin, setOptions } from '@kubb/core'
import { createMockedAdapter } from '@kubb/core/mocks'
import { describe, expect, it } from 'vitest'
import { addGenerator, addMacro, addTemplate, setMacros } from './composables.ts'
import { defineExtension } from './extension.ts'
import { defineTemplate } from './template.ts'
import type { Generator, TemplateContext } from './types.ts'

async function build({ schemas = [], operations = [] }: { schemas?: Array<SchemaNode>; operations?: Array<OperationNode> }, ...plugins: Array<Plugin>) {
  const config: Config = {
    root: '.',
    input: './petStore.yaml',
    output: { path: './gen' },
    parsers: [],
    adapter: createMockedAdapter({ parse: async () => ({ node: ast.factory.createInput({ schemas, operations }), document: null }) }),
    plugins,
    storage: memoryStorage(),
  }
  await createKubb(config, { hooks: new Hookable<KubbHooks>() }).build()
}

function optionsPlugin(options: Record<string, unknown>, generator: Generator, macros: Array<ast.Macro> = []): Plugin {
  return defineExtension({
    kind: 'plugin',
    meta: { name: 'options-plugin' },
    hooks: {
      'kubb:plugin:setup'() {
        setOptions({ output: { path: '.' }, exclude: [], override: [], ...options } as never)
        setMacros(macros)
        addGenerator(generator)
      },
    },
  })()
}

const operation = (operationId: string, extra: Partial<OperationNode> = {}) =>
  ast.factory.createOperation({ operationId, method: 'GET', path: `/${operationId}`, parameters: [], responses: [], tags: [], ...extra })

type Visit = (ctx: TemplateContext, node: SchemaNode | OperationNode) => void

describe('generatorVisitor options', () => {
  it('filters operations by vendor extension in exclude, include, and override', async () => {
    const operations = [
      operation('hidden', { extensions: { 'x-org-ignore': true } }),
      operation('shown', { extensions: { 'x-org-ignore': false, 'x-org-beta': 'yes' } }),
      operation('plain'),
    ]
    const run = async (options: Record<string, unknown>) => {
      const seen: Array<{ operationId: string; marker?: string }> = []
      await build(
        { operations },
        optionsPlugin(options, {
          name: 'extension-filter-gen',
          operation(node, ctx) {
            seen.push({ operationId: node.operationId, marker: (ctx.options as { marker?: string }).marker })
            return null
          },
        }),
      )
      return seen
    }

    expect((await run({ exclude: [{ type: 'extension', key: 'x-org-ignore', value: true }] })).map(({ operationId }) => operationId)).toEqual([
      'shown',
      'plain',
    ])
    expect((await run({ include: [{ type: 'extension', key: 'x-org-beta' }] })).map(({ operationId }) => operationId)).toEqual(['shown'])
    expect(await run({ override: [{ type: 'extension', key: 'x-org-ignore', options: { marker: 'flagged' } }] })).toEqual([
      { operationId: 'hidden', marker: 'flagged' },
      { operationId: 'shown', marker: 'flagged' },
      { operationId: 'plain', marker: undefined },
    ])
  })

  it('matches a method filter in either case', async () => {
    const operations = ['GET', 'POST'].map((method) => operation(method, { method: method as 'GET', path: '/pets' }))
    const run = async (pattern: string | RegExp) => {
      const seen: Array<string> = []
      await build(
        { operations },
        optionsPlugin(
          { include: [{ type: 'method', pattern }] },
          {
            name: 'method-filter-gen',
            operation: (node) => {
              seen.push(node.operationId)
              return null
            },
          },
        ),
      )
      return seen
    }

    for (const pattern of ['get', /get/]) expect(await run(pattern)).toEqual(['GET'])
    expect(await run('DELETE')).toEqual([])
    // A negative pattern written for the lowercase name keeps excluding the method.
    for (const pattern of [/^(?!get$)/, '^(?!GET$)']) expect(await run(pattern)).toEqual(['POST'])
  })

  it('gives an override output its mode', async () => {
    const seen: Array<unknown> = []
    await build(
      { schemas: ['A', 'B', 'C'].map((name) => ast.factory.createSchema({ name, type: 'string' })) },
      optionsPlugin(
        {
          output: { path: 'types' },
          override: [
            { type: 'schemaName', pattern: 'A', options: { output: { path: 'admin' } } },
            { type: 'schemaName', pattern: 'B', options: { output: { path: 'admin.ts' } } },
          ],
        },
        {
          name: 'override-output-gen',
          schema: (_node, ctx) => {
            seen.push((ctx.options as { output: unknown }).output)
            return null
          },
        },
      ),
    )

    expect(seen).toEqual([
      { path: 'admin', mode: 'directory' },
      { path: 'admin.ts', mode: 'file' },
      { path: 'types', mode: 'directory' },
    ])
  })

  it('passes the same transformed node to operation and operations generators', async () => {
    const perNode: Array<OperationNode> = []
    let batch: Array<OperationNode> = []
    await build(
      { operations: [operation('getPet', { path: '/pet' })] },
      optionsPlugin(
        {},
        {
          name: 'transform-gen',
          operation(node) {
            perNode.push(node)
            return null
          },
          operations(nodes) {
            batch = nodes
            return null
          },
        },
        [{ name: 'suffix-operation-id', operation: (node) => ({ ...node, operationId: `${node.operationId}X` }) }],
      ),
    )

    expect(perNode).toHaveLength(1)
    expect(batch).toHaveLength(1)
    expect(perNode[0]?.operationId).toBe('getPetX')
    expect(batch[0]).toBe(perNode[0])
  })
})

describe('files that import a schema an override changes', () => {
  const refTo = (name: string) => ast.factory.createSchema({ type: 'ref', name, ref: `#/components/schemas/${name}` })
  const objectWith = (name: string, target: string) =>
    ast.factory.createSchema({ type: 'object', name, properties: [ast.factory.createProperty({ name: 'value', required: true, schema: refTo(target) })] })
  const document = {
    schemas: [objectWith('Pet', 'Status'), objectWith('Order', 'Status'), ast.factory.createSchema({ type: 'string', name: 'Status' })],
    operations: [
      operation('findPets', { parameters: [ast.factory.createParameter({ name: 'pet', in: 'query', required: true, schema: refTo('Pet') })] }),
      operation('getOrder'),
    ],
  }
  const moved = { path: 'moved' }
  const movePet = { override: [{ type: 'schemaName', pattern: '^Pet$', options: { output: moved } }] }

  function typesPlugin(options: Record<string, unknown>, visit: Visit = () => {}, macros: Array<ast.Macro> = []): Plugin {
    return defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-types' },
      setup() {
        setOptions({ output: { path: 'types' }, ...options } as never)
        addMacro(...macros)
        addTemplate(defineTemplate({ kind: 'Schema', render: (node, ctx) => visit(ctx, node) as undefined }))
        addTemplate(defineTemplate({ kind: 'Operation', render: (node, ctx) => visit(ctx, node) as undefined }))
      },
    })()
  }

  function readerPlugin(visit: (ctx: TemplateContext) => void): Plugin {
    return defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-reader' },
      setup() {
        setOptions({ output: { path: 'reader' } } as never)
        addTemplate(defineTemplate({ kind: 'Operations', render: (_nodes, ctx) => visit(ctx) as undefined }))
      },
    })()
  }

  const outputOf = (options: unknown) => (options as { output: { path: string } } | null)?.output.path

  async function importPaths(options: Record<string, unknown>, getOutput = (ctx: TemplateContext) => (ctx.options as { output: never }).output) {
    const paths: Record<string, Array<string>> = {}
    const visit: Visit = (ctx, node) => {
      const isOperation = node.kind === 'Operation'
      const schema = isOperation ? node.parameters[0]?.schema : node
      if (!schema) return
      const imports = ctx.resolver.imports({ node: schema, root: '/gen', output: getOutput(ctx) })
      paths[(isOperation ? node.operationId : node.name) ?? ''] = imports.map((entry) => entry.path)
    }
    await build(document, typesPlugin(options, visit))
    return paths
  }

  it('imports a schema from the output its override gives it', async () => {
    const options = { override: [{ type: 'schemaName', pattern: '^Status$', options: { output: moved } }] }

    expect(await importPaths(options)).toMatchObject({ Pet: ['/gen/moved/status.ts'], Order: ['/gen/moved/status.ts'] })
  })

  it('imports a schema from the output it inherits from a schema that uses it', async () => {
    expect(await importPaths(movePet)).toMatchObject({
      Pet: ['/gen/moved/status.ts'],
      Order: ['/gen/moved/status.ts'],
      findPets: ['/gen/moved/pet.ts'],
    })
  })

  it('imports a schema from its own output when only the operation moves', async () => {
    const options = { override: [{ type: 'operationId', pattern: '^findPets$', options: { output: moved } }] }

    expect(await importPaths(options)).toMatchObject({ findPets: ['/gen/types/pet.ts'] })
  })

  it('imports from a single file that an override writes a schema to', async () => {
    const options = { override: [{ type: 'schemaName', pattern: '^Status$', options: { output: { path: 'moved.ts' } } }] }

    expect(await importPaths(options)).toMatchObject({ Pet: ['/gen/moved.ts'], Order: ['/gen/moved.ts'] })
  })

  it('points file() at the file another plugin moves a schema to', async () => {
    const paths: Array<string> = []
    await build(
      document,
      typesPlugin(movePet),
      readerPlugin((ctx) => paths.push(...document.schemas.map((schema) => ctx.file(schema, { plugin: 'plugin-types' as never }).path))),
    )

    expect(paths.map((path) => path.split('/').at(-2))).toEqual(['moved', 'types', 'moved'])
  })

  it('keeps an output that the template picks itself', async () => {
    const output = { path: 'picked', mode: 'directory' } as never

    expect(await importPaths(movePet, () => output)).toMatchObject({ Order: ['/gen/picked/status.ts'], findPets: ['/gen/picked/pet.ts'] })
  })

  it.each([
    { name: 'moves with a schema that uses it', options: movePet, paths: { Pet: 'moved', Status: 'moved', Order: 'types' } },
    {
      name: 'is kept by a schema that uses it',
      options: { include: [{ type: 'schemaName', pattern: '^Order$' }] },
      paths: { Pet: undefined, Status: 'types', Order: 'types' },
    },
  ])('points another plugin at the file of a schema that $name', async ({ options, paths }) => {
    const seen: Record<string, unknown> = {}
    await build(
      document,
      typesPlugin(options),
      readerPlugin((ctx) => {
        const types = ctx.from('plugin-types' as never)
        for (const name of Object.keys(paths)) seen[name] = [outputOf(types.options(name)), types.resolver.name(name).import?.path.split('/').at(-2)]
      }),
    )

    expect(seen).toEqual(Object.fromEntries(Object.entries(paths).map(([name, path]) => [name, [path, path]])))
  })

  it('reads the options of an operation, and of a schema by its name after the macros', async () => {
    const seen: Record<string, unknown> = {}
    const rename: ast.Macro = {
      name: 'rename',
      schema: (node) => (node.name === 'Status' && node.type === 'string' ? { ...node, name: 'ApiStatus' } : undefined),
    }
    const override = [
      { type: 'schemaName', pattern: '^ApiStatus$', options: { output: moved } },
      { type: 'operationId', pattern: '^findPets$', options: { output: moved } },
    ]
    await build(
      document,
      typesPlugin(
        { override },
        (ctx, node) => {
          const own = ctx.from()
          if (node.kind === 'Operation') seen[node.operationId] = outputOf(own.options(node))
          else seen[node.name ?? ''] = [own.options(node) === ctx.options, outputOf(own.options(node.name ?? ''))]
        },
        [rename],
      ),
    )

    expect(seen).toEqual({ Pet: [true, 'types'], Order: [true, 'types'], ApiStatus: [true, 'moved'], findPets: 'moved', getOrder: 'types' })
  })

  it.each([
    {
      name: 'the rules leave out',
      options: { include: [{ type: 'schemaName', pattern: '^Pet$' }] },
      own: ['types', '/types/status.ts'],
      others: { Order: ['types', 'types'], Status: [undefined, undefined] },
    },
    {
      name: 'has other options',
      options: { override: [{ type: 'schemaName', pattern: '^Status$', options: { output: moved } }] },
      own: ['moved', '/moved/status.ts'],
      others: { Order: ['moved', 'moved'], Status: ['types', 'types'] },
    },
  ])('keeps a schema apart from one that $name, when a macro gives it that name', async ({ options, own, others }) => {
    const written: Record<string, unknown> = {}
    const seen: Record<string, unknown> = {}
    const names: Record<string, string> = { Order: 'Status', Status: 'Old' }
    const rename: ast.Macro = { name: 'rename', schema: (node) => (node.type === 'string' && node.name ? { ...node, name: names[node.name] } : undefined) }
    const schemas = [objectWith('Pet', 'Order'), ...['Order', 'Status'].map((name) => ast.factory.createSchema({ type: 'string', name }))]
    await build(
      { schemas },
      typesPlugin(
        options,
        (ctx) => {
          const own = ctx.from()
          written.Status = [outputOf(own.options('Status')), own.resolver.name('Status').import?.path.slice(-'/types/status.ts'.length)]
        },
        [rename],
      ),
      readerPlugin((ctx) => {
        const types = ctx.from('plugin-types' as never)
        for (const name of ['Order', 'Status']) seen[name] = [outputOf(types.options(name)), types.resolver.name(name).import?.path.split('/').at(-2)]
      }),
    )

    expect(written).toEqual({ Status: own })
    expect(seen).toEqual(others)
  })

  it('returns null for the options of a schema the document does not have', async () => {
    const seen: Array<unknown> = []
    await build(
      document,
      typesPlugin({}),
      readerPlugin((ctx) =>
        seen.push(ctx.from('plugin-types' as never).options('Unknown'), ctx.from().options('Unknown'), outputOf(ctx.from().options('Pet'))),
      ),
    )

    expect(seen).toEqual([null, null, 'reader'])
  })
})
