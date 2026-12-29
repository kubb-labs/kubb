import { ast, type OperationNode, type Printer, type PrinterFactoryOptions, type SchemaNode } from '@kubb/ast'
import { type Config, Hookable, Driver, type KubbHooks, memoryStorage, type Plugin } from '@kubb/core'
import { createMockedAdapter } from '@kubb/core/mocks'
import { describe, expect, it, vi } from 'vitest'
import { Code, File, Schema } from '@kubb/renderer-jsx'
import { jsx } from '@kubb/renderer-jsx/jsx-runtime'
import { pluginRecords } from './record.ts'
import { readResolver } from './resolver/registry.ts'
import { definePrinter } from './printer.ts'
import { defineTemplate } from './template.ts'
import { defineExtension } from './extension.ts'
import { Resolver } from './resolver/resolver.ts'
import type { PluginType, PrinterContext } from './types.ts'

type SubtreePrinterOptions = PrinterFactoryOptions<'subtree', { depth: number; from: PrinterContext['from'] }, string>

const ref = (name: string) => ast.factory.createSchema({ type: 'ref', name, ref: `#/components/schemas/${name}` })

function adapter(meta?: { tags: Array<{ name: string; parent: string }> }) {
  const schemas: Array<SchemaNode> = [
    ast.factory.createSchema({
      type: 'object',
      name: 'Pet',
      properties: [ast.factory.createProperty({ name: 'store', required: false, schema: ref('Store') })],
      pointer: '#/components/schemas/Pet',
    }),
    ast.factory.createSchema({ type: 'object', name: 'Store', properties: [], pointer: '#/components/schemas/Store' }),
    ast.factory.createSchema({ type: 'object', name: 'Unused', properties: [], pointer: '#/components/schemas/Unused' }),
  ]
  const operations: Array<OperationNode> = [
    ast.factory.createOperation({
      operationId: 'getPet',
      method: 'GET',
      path: '/pet',
      tags: ['pet'],
      parameters: [ast.factory.createParameter({ name: 'pet', in: 'query', required: false, schema: ref('Pet') })],
    }),
    ast.factory.createOperation({ operationId: 'getStore', method: 'GET', path: '/store', tags: ['store'] }),
  ]
  return createMockedAdapter({ parse: async () => ({ node: ast.factory.createInput({ schemas, operations, meta: meta ?? {} }), document: null }) })
}

async function build(plugins: Array<Plugin>, meta?: Parameters<typeof adapter>[0]) {
  const config: Config = {
    root: '.',
    input: './petStore.yaml',
    output: { path: './gen' },
    adapter: adapter(meta),
    plugins,
    storage: memoryStorage(),
  }
  const driver = new Driver(config, { hooks: new Hookable<KubbHooks>() })
  await driver.setup()
  const { diagnostics } = await driver.run()
  return { driver, diagnostics, files: driver.fileManager.files.map((file) => file.path).sort() }
}

const fileTemplate = defineTemplate({
  kind: 'Schema',
  render: (node) => ast.factory.createFile({ path: `gen/${node.name}.ts`, baseName: 'x.ts', sources: [] }),
})

function examplePlugin(log: Array<string>, include?: Array<{ type: 'tag' | 'schemaName'; pattern: string }>) {
  return defineExtension({
    kind: 'plugin',
    meta: { name: 'plugin-example' },
    setup: (options) => ({
      options: include ? { ...options, include } : options,
      resolver: { name: (name: string) => `Api${name}` },
      macros: [{ name: 'suffix', schema: (node: SchemaNode) => ({ ...node, description: 'macro' }) }],
      templates: [
        defineTemplate({
          kind: 'Schema',
          render(node, ctx) {
            log.push(`schema:${ctx.resolver.name(node.name ?? '')}:${node.description}`)
            return [ast.factory.createFile({ path: `gen/${ctx.resolver.name(node.name ?? '')}.ts`, baseName: 'x.ts', sources: [] })]
          },
        }),
        defineTemplate({
          kind: 'Operation',
          render(node) {
            log.push(`operation:${node.operationId}`)
            return []
          },
        }),
        defineTemplate({
          kind: 'Operations',
          render({ operations }) {
            log.push(`operations:${operations.map((node) => node.operationId).join(',')}`)
            return []
          },
        }),
      ],
    }),
  })()
}

function errorsOf(diagnostics: Awaited<ReturnType<typeof build>>['diagnostics']) {
  return diagnostics.filter((diagnostic) => diagnostic.severity === 'error')
}

describe('createVisitor', () => {
  it('keeps what setup returns on the record of the plugin', async () => {
    const { driver } = await build([examplePlugin([])])
    const record = pluginRecords(driver.memo).get('plugin-example')

    expect(record?.templates.map(({ name, kind }) => `${name}:${kind}`)).toStrictEqual([
      'plugin-example Schema template:Schema',
      'plugin-example Operation template:Operation',
      'plugin-example Operations template:Operations',
    ])
    expect(readResolver({ name: 'plugin-example', ctx: driver }).name('Pet')).toBe('ApiPet')
    expect(readResolver({ name: 'plugin-example', ctx: driver })).toBe(record?.resolver)
  })

  it('gives a plugin that is not defined with kit one default resolver', async () => {
    const { driver } = await build([{ meta: { name: 'plugin-core' } }])

    expect(pluginRecords(driver.memo).has('plugin-core')).toBe(false)
    expect(readResolver({ name: 'plugin-core', ctx: driver }).name('Pet')).toBe('pet')
    expect(readResolver({ name: 'plugin-core', ctx: driver })).toBe(readResolver({ name: 'plugin-core', ctx: driver }))
  })

  it('ignores a `record` that a plugin without kit puts on its own visitor', async () => {
    const own = { record: { state: {} }, visit() {} }
    const seen: Array<unknown> = []
    const reader = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-reader' },
      setup: () => ({
        templates: [
          defineTemplate({
            kind: 'Schema',
            render(node, ctx) {
              if (node.name === 'Pet') seen.push(ctx.from('plugin-core' as never).options('Pet'))
              return []
            },
          }),
        ],
      }),
    })
    const { driver, diagnostics } = await build([{ meta: { name: 'plugin-core' }, setup: () => ({ visitor: own }) }, reader()])

    expect(diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toStrictEqual([])
    expect(seen).toHaveLength(1)
    expect(pluginRecords(driver.memo).get('plugin-core')?.state).toBeUndefined()
    expect(readResolver({ name: 'plugin-core', ctx: driver }).name('Pet')).toBe('pet')
  })

  it('skips a node of a kind that has no template', async () => {
    const log: Array<string> = []
    const { driver } = await build([examplePlugin(log)])
    const plugin = driver.plugins.get('plugin-example')!
    log.length = 0

    await plugin.visitor?.visit?.({ kind: 'Channel', name: 'petCreated' } as never, driver.getContext(plugin))

    expect(log).toStrictEqual([])
  })

  it('keeps the user options when setup returns none', async () => {
    const template = defineTemplate({ kind: 'Schema', render: () => [] })
    const plugin = defineExtension<PluginType<'plugin-void', { include?: Array<{ type: 'schemaName'; pattern: string }> }>>({
      kind: 'plugin',
      meta: { name: 'plugin-void' },
      setup: () => ({ templates: [template] }),
    })

    const { driver } = await build([plugin({ include: [{ type: 'schemaName', pattern: '^Pet$' }] })])

    expect(pluginRecords(driver.memo).get('plugin-void')?.templates).toHaveLength(1)
    expect(driver.plugins.get('plugin-void')?.options).toMatchObject({
      include: [{ type: 'schemaName', pattern: '^Pet$' }],
      output: { path: '.', mode: 'directory' },
    })
  })

  it('runs macros, the resolver and every template kind', async () => {
    const log: Array<string> = []

    const { diagnostics, files } = await build([examplePlugin(log)])

    expect(diagnostics.filter((diagnostic) => diagnostic.severity !== 'info')).toStrictEqual([])
    expect(log).toStrictEqual([
      'schema:ApiPet:macro',
      'schema:ApiStore:macro',
      'schema:ApiUnused:macro',
      'operation:getPet',
      'operation:getStore',
      'operations:getPet,getStore',
    ])
    expect(files).toStrictEqual(['gen/ApiPet.ts', 'gen/ApiStore.ts', 'gen/ApiUnused.ts'])
  })

  it('filters operations and prunes the schemas they do not reach', async () => {
    const log: Array<string> = []

    const { files } = await build([examplePlugin(log, [{ type: 'tag', pattern: 'pet' }])])

    expect(log).toStrictEqual(['schema:ApiPet:macro', 'schema:ApiStore:macro', 'operation:getPet', 'operations:getPet'])
    expect(files).toStrictEqual(['gen/ApiPet.ts', 'gen/ApiStore.ts'])
  })

  it('keeps the schemas of an operation a macro moves into an operation include', async () => {
    const log: Array<string> = []
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-retag' },
      setup: (options) => ({
        options: { ...options, include: [{ type: 'tag', pattern: '^moved$' }] },
        macros: [
          {
            name: 'retag',
            operation(node: OperationNode) {
              log.push(`macro:${node.operationId}`)
              return node.operationId === 'getPet' ? { ...node, tags: ['moved'] } : node
            },
          },
        ],
        templates: [
          fileTemplate,
          defineTemplate({
            kind: 'Operation',
            render(node) {
              log.push(`operation:${node.operationId}:${node.tags.join(',')}`)
              return []
            },
          }),
        ],
      }),
    })()

    const { files } = await build([plugin])

    expect(files).toStrictEqual(['gen/Pet.ts', 'gen/Store.ts'])
    // The macro runs once per operation, and the operation visit reuses that result.
    expect(log).toStrictEqual(['macro:getPet', 'macro:getStore', 'operation:getPet:moved'])
  })

  it('reports a macro failure from operation pruning in a plugin with only a schema template', async () => {
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-macro-fails' },
      setup: (options) => ({
        options: { ...options, include: [{ type: 'tag', pattern: '^pet$' }] },
        macros: [
          {
            name: 'fails',
            operation(node: OperationNode) {
              if (node.operationId === 'getPet') throw new Error('retag failed')
              return node
            },
          },
        ],
        templates: [defineTemplate({ kind: 'Schema', render: () => null })],
      }),
    })()

    const { diagnostics } = await build([plugin])

    expect(diagnostics).toContainEqual(expect.objectContaining({ severity: 'error', message: expect.stringContaining('retag failed') }))
  })

  it('keeps the schemas a schemaName include references', async () => {
    const log: Array<string> = []

    const { files } = await build([examplePlugin(log, [{ type: 'schemaName', pattern: '^Pet$' }])])

    expect(log).toStrictEqual(['schema:ApiPet:macro', 'schema:ApiStore:macro', 'operations:'])
    expect(files).toStrictEqual(['gen/ApiPet.ts', 'gen/ApiStore.ts'])
  })

  it('keeps referenced schemas when a schemaName include meets an exclude and no macro', async () => {
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-referenced' },
      setup: (options) => ({
        options: { ...options, include: [{ type: 'schemaName', pattern: '^Pet$' }], exclude: [{ type: 'schemaName', pattern: '^Unused$' }] },
        templates: [fileTemplate],
      }),
    })()

    const { files } = await build([plugin])

    expect(files).toStrictEqual(['gen/Pet.ts', 'gen/Store.ts'])
  })

  it('follows a reference a macro adds to a kept schema', async () => {
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-macro-ref' },
      setup: (options) => ({
        options: { ...options, include: [{ type: 'schemaName', pattern: '^Pet$' }] },
        macros: [
          {
            name: 'link',
            schema: (node: SchemaNode) =>
              node.name === 'Store' ? { ...node, properties: [ast.factory.createProperty({ name: 'unused', required: false, schema: ref('Unused') })] } : node,
          },
        ],
        templates: [fileTemplate],
      }),
    })()

    const { files } = await build([plugin])

    expect(files).toStrictEqual(['gen/Pet.ts', 'gen/Store.ts', 'gen/Unused.ts'])
  })

  it('drops the schemas only an excluded schema references', async () => {
    const filesFor = async (pattern: string) => {
      const plugin = defineExtension({
        kind: 'plugin',
        meta: { name: 'plugin-exclude' },
        setup: (options) => ({ options: { ...options, exclude: [{ type: 'schemaName', pattern }] }, templates: [fileTemplate] }),
      })()
      return (await build([plugin])).files
    }

    expect(await filesFor('^Pet$')).toStrictEqual(['gen/Unused.ts'])
    expect(await filesFor('^Store$')).toStrictEqual(['gen/Pet.ts', 'gen/Unused.ts'])
  })

  it('reads the resolver of another plugin with ctx.getResolver in a template and kubb:plugins:end', async () => {
    const seen: Array<string> = []
    const reader = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-reader' },
      hooks: {
        'kubb:plugins:end'(_payload, ctx) {
          seen.push(`end:${ctx.getResolver('plugin-example').name('Pet')}`)
        },
      },
      setup: () => ({
        templates: [
          defineTemplate({
            kind: 'Schema',
            render(node, ctx) {
              if (node.name === 'Pet') seen.push(`schema:${ctx.getResolver('plugin-example').name('Pet')}`)
              return null
            },
          }),
        ],
      }),
    })()

    await build([examplePlugin([]), reader])

    expect(seen).toStrictEqual(['schema:ApiPet', 'end:ApiPet'])
  })

  it('throws KUBB_PLUGIN_NOT_FOUND from ctx.getResolver(name) for a plugin the config does not have', async () => {
    const reader = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-typo' },
      setup: () => ({
        templates: [
          defineTemplate({
            kind: 'Schema',
            render(_node, ctx) {
              ctx.getResolver('plugin-exampel')
              return null
            },
          }),
        ],
      }),
    })()

    const { diagnostics } = await build([examplePlugin([]), reader])

    expect(diagnostics).toContainEqual(expect.objectContaining({ code: 'KUBB_PLUGIN_NOT_FOUND', message: expect.stringContaining('plugin-exampel') }))
  })

  it('warns when the resolver of a plugin replaces a default resolver that was already read', async () => {
    const early = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-early' },
      setup(_options, ctx) {
        readResolver({ name: 'plugin-example', ctx })
      },
    })()

    const { diagnostics } = await build([early, examplePlugin([])])

    expect(diagnostics).toContainEqual(
      expect.objectContaining({ severity: 'warning', message: expect.stringContaining('The resolver of "plugin-example" was read with `getResolver`') }),
    )
  })

  it('tags the resolver of a plugin without templates', async () => {
    const setTags = vi.spyOn(Resolver.prototype, 'setTags')
    const tags = [{ name: 'pet', parent: 'animals' }]
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-tags' },
      setup: () => ({ options: {}, resolver: { name: (name: string) => name } }),
    })()

    const { driver } = await build([plugin], { tags })

    expect(setTags.mock.contexts).toContain(readResolver({ name: 'plugin-tags', ctx: driver }))
    expect(setTags).toHaveBeenCalledWith(tags)
    setTags.mockRestore()
  })

  it('builds ctx.printer once per build and once per matching override', async () => {
    const built: Array<unknown> = []
    const seen: Array<[string, unknown]> = []
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-printer' },
      setup: (options) => ({
        options: { ...options, override: [{ type: 'schemaName', pattern: '^Pet$', options: { label: 'pet' } }] },
        printer(ctx) {
          const printer = { label: (ctx.options as { label?: string }).label }
          built.push(printer)
          return printer
        },
        templates: [
          defineTemplate({
            kind: 'Schema',
            render(node, ctx) {
              seen.push([node.name ?? '', ctx.printer])
              return null
            },
          }),
        ],
      }),
    })()

    await build([plugin])

    expect(built).toStrictEqual([{ label: 'pet' }, { label: undefined }])
    expect(seen.map(([name, printer]) => [name, built.indexOf(printer)])).toStrictEqual([
      ['Pet', 0],
      ['Store', 0],
      ['Unused', 1],
    ])
  })

  it('fires kubb:generate:* after the templates of each kind, with the template context', async () => {
    const seen: Array<string> = []
    const contexts: Array<unknown> = []
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-context' },
      hooks: {
        'kubb:generate:schema'(node, ctx) {
          if (node.name !== 'Pet') return
          seen.push('generate:schema')
          contexts.push(ctx)
        },
        'kubb:generate:operation'(node) {
          if (node.operationId === 'getPet') seen.push('generate:operation')
        },
        'kubb:generate:operations'(nodes) {
          seen.push(`generate:operations:${nodes.length}`)
        },
      },
      setup: () => ({
        templates: [
          defineTemplate({
            kind: 'Schema',
            render(node, ctx) {
              if (node.name !== 'Pet') return null
              seen.push('schema')
              contexts.push(ctx)
              return null
            },
          }),
          defineTemplate({ kind: 'Operation', render: () => null }),
          defineTemplate({ kind: 'Operations', render: () => null }),
        ],
      }),
    })()

    const { diagnostics } = await build([plugin])

    expect(errorsOf(diagnostics)).toStrictEqual([])
    expect(seen).toStrictEqual(['schema', 'generate:schema', 'generate:operation', 'generate:operations:2'])
    expect(contexts[0]).toBe(contexts[1])
  })

  it('points ctx.file and ctx.from at the same file', async () => {
    const paths: Array<[string, string | undefined]> = []
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-file' },
      setup: () => ({
        templates: [
          defineTemplate({
            kind: 'Schema',
            render(node, ctx) {
              paths.push([ctx.file(node).path, ctx.from().resolver.name(node.name!).import?.path])
              return null
            },
          }),
        ],
      }),
    })({ output: { path: 'models', mode: 'directory' } })

    await build([plugin])

    expect(paths).toHaveLength(3)
    for (const [file, from] of paths) {
      expect(file).toContain('models')
      expect(from).toBe(file)
    }
  })

  it('leaves ctx.printer undefined without a printer', async () => {
    const printers: Array<unknown> = []
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-no-printer' },
      setup: () => ({
        templates: [
          defineTemplate({
            kind: 'Schema',
            render(_node, ctx) {
              printers.push(ctx.printer)
              return null
            },
          }),
        ],
      }),
    })()

    await build([plugin])

    expect(printers).toStrictEqual([undefined, undefined, undefined])
  })

  it('gives printer handlers ctx.from and passes transform options to the whole subtree', async () => {
    const seen: Array<string> = []
    const printer = definePrinter<SubtreePrinterOptions>((options) => ({
      name: 'subtree',
      options,
      nodes: {
        object(node, ctx) {
          return node.properties.map((property) => ctx!.transform(property.schema, { depth: this.options.depth + 1 })).join(',')
        },
        ref(node) {
          const ref = this.options.from().resolver.name(node.name ?? '')
          seen.push(`${ref.name}:${this.options.depth}:${ref.import ? 'import' : 'none'}`)
          return ref.name
        },
      },
    }))
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-subtree' },
      setup: () => ({
        resolver: { name: (name: string) => `Api${name}` },
        printer: ({ from }) => printer({ depth: 0, from }),
        templates: [
          defineTemplate({
            kind: 'Schema',
            render(node, ctx) {
              if (node.name === 'Pet') (ctx.printer as Printer<SubtreePrinterOptions>).print(node)
              return null
            },
          }),
        ],
      }),
    })()

    const { diagnostics } = await build([plugin])

    expect(errorsOf(diagnostics)).toStrictEqual([])
    expect(seen).toStrictEqual(['ApiStore:1:import'])
  })

  it('gives a printer ctx.from() while JSX renders, and every hook ctx.getResolver(), without a warning', async () => {
    const seen: Array<string> = []
    type RefPrinterOptions = PrinterFactoryOptions<'refs', Pick<PrinterContext, 'from'>, string>
    const printer = definePrinter<RefPrinterOptions>((options) => ({
      name: 'refs',
      options,
      nodes: {
        object: (node, ctx) => node.properties.map((property) => ctx!.transform(property.schema)).join(','),
        ref(node) {
          const { name, import: refImport } = this.options.from().resolver.name(node.name ?? '')
          if (refImport) this.import(refImport)
          return `${name} from ${refImport?.path}`
        },
      },
    }))
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-refs' },
      setup: () => ({
        resolver: { name: (name: string) => `Api${name}` },
        printer: ({ from }) => printer({ from }),
        templates: [
          defineTemplate({
            kind: 'Schema',
            render(node, ctx) {
              const children = (code: string) => {
                seen.push(`${node.name}: ${code}`)
                return jsx(Code, { name: node.name ?? '', children: code })
              }
              return jsx(File, { ...ctx.file(node), children: jsx(Schema<string>, { node, printer: ctx.printer as Printer<RefPrinterOptions>, children }) })
            },
          }),
        ],
      }),
      hooks: {
        'kubb:build:start'(_payload, ctx) {
          seen.push(ctx.getResolver('plugin-refs').name('Start'))
        },
        'kubb:plugins:end'({ files }, ctx) {
          seen.push(ctx.getResolver('plugin-refs').name(`End${files.length}`))
        },
      },
    })()

    const { diagnostics, driver } = await build([plugin])
    const pet = driver.fileManager.files.find((file) => file.path.endsWith('pet.ts'))

    expect(diagnostics.filter((diagnostic) => diagnostic.severity !== 'info')).toStrictEqual([])
    expect(seen).toStrictEqual(['ApiStart', expect.stringMatching(/^Pet: ApiStore from .*gen\/store\.ts$/), 'ApiEnd3'])
    // With the file as its `root`, the import is written relative to it.
    expect(pet?.imports).toEqual([expect.objectContaining({ path: expect.stringMatching(/gen\/store\.ts$/), root: pet?.path })])
  })

  describe('templates', () => {
    it('names the plugin and kind when a template returns something that is not JSX or a file', async () => {
      const plugin = defineExtension({
        kind: 'plugin',
        meta: { name: 'plugin-label' },
        setup: () => ({ templates: [defineTemplate({ kind: 'Schema', render: () => 'export type Pet = {}' })] }),
      })()

      const { diagnostics } = await build([plugin])

      expect(diagnostics).toContainEqual(
        expect.objectContaining({
          severity: 'warning',
          message: expect.stringContaining('"plugin-label Schema template" returned a value that is not JSX or a file'),
        }),
      )
    })

    it('runs a template whose render is a class method', async () => {
      class PetTemplate {
        readonly kind = 'Schema' as const
        render(node: SchemaNode) {
          return node.name === 'Pet' ? ast.factory.createFile({ baseName: 'Pet.ts', path: 'gen/Pet.ts', sources: [] }) : null
        }
      }
      const plugin = defineExtension({
        kind: 'plugin',
        meta: { name: 'plugin-class-template' },
        setup: () => ({ templates: [new PetTemplate()] }),
      })()

      const { files } = await build([plugin])

      expect(files).toStrictEqual(['gen/Pet.ts'])
    })

    it('writes JSX and AST files from templates, in the order setup returns them', async () => {
      const log: Array<string> = []
      const plugin = defineExtension({
        kind: 'plugin',
        meta: { name: 'plugin-templates' },
        setup: () => ({
          templates: [
            defineTemplate({ kind: 'Schema', render: (node) => (log.push(`first:${node.name}`), null) }),
            defineTemplate({
              kind: 'Schema',
              render(node) {
                log.push(`second:${node.name}`)
                return jsx(File, {
                  baseName: `${node.name}.ts`,
                  path: `gen/${node.name}.ts`,
                  children: jsx(Code, { name: node.name ?? '', children: `export type ${node.name} = {}` }),
                })
              },
            }),
            defineTemplate({
              kind: 'Operation',
              render: (node) => ast.factory.createFile({ baseName: `${node.operationId}.ts`, path: `gen/${node.operationId}.ts`, sources: [] }),
            }),
            defineTemplate({
              kind: 'Operations',
              render: (node) =>
                [ast.factory.createFile({ baseName: 'index.ts', path: 'gen/index.ts', sources: [] })].filter(() => node.operations.length === 2),
            }),
          ],
        }),
      })()

      const { files, diagnostics } = await build([plugin])

      expect(diagnostics.filter((diagnostic) => diagnostic.severity !== 'info')).toStrictEqual([])
      expect(log.slice(0, 2)).toStrictEqual(['first:Pet', 'second:Pet'])
      expect(files).toStrictEqual(['gen/Pet.ts', 'gen/Store.ts', 'gen/Unused.ts', 'gen/getPet.ts', 'gen/getStore.ts', 'gen/index.ts'])
    })
  })

  it('writes the import of a generated file relative in a template that returns a file', async () => {
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-files' },
      setup: () => ({
        templates: [
          defineTemplate({
            kind: 'Schema',
            render(node, ctx) {
              const store = ctx.from().resolver.name('Store')
              const outside = ast.factory.createImport({ names: [{ name: 'client', space: 'value' }], path: '/src/client' })
              const code = [ast.factory.createText(`export type ${node.name} = [${store}, typeof client]`)]
              return ast.factory.createFile({ ...ctx.file(node), imports: [store.import!, outside], sources: [ast.factory.createSource({ nodes: code })] })
            },
          }),
        ],
      }),
    })()

    const { driver } = await build([plugin])
    const pet = driver.fileManager.files.find((file) => file.path.endsWith('pet.ts'))

    expect(pet?.imports.map(({ path, root }) => ({ path, root }))).toStrictEqual([
      { path: expect.stringMatching(/store\.ts$/), root: pet?.path },
      { path: '/src/client', root: undefined },
    ])
  })
})
