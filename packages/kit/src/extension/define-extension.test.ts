import { ast, type OperationNode, type Printer, type PrinterFactoryOptions, type SchemaNode } from '@kubb/ast'
import { Resolver } from '@kubb/core'
import type { Config, Plugin, PrinterContext } from '@kubb/core'
import { Generation, createMockedAdapter, readResolver } from '@kubb/core/testing'
import { describe, expect, it, vi } from 'vitest'
import { Code, File, Schema } from '@kubb/renderer-jsx'
import { jsx } from '@kubb/renderer-jsx/jsx-runtime'
import { definePrinter } from '../printer/printer.ts'
import { defineTemplate } from './define-template.ts'
import { defineExtension } from './define-extension.ts'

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
  return createMockedAdapter({ parse: async () => ({ node: ast.factory.createInput({ schemas, operations, meta: meta ?? {} }) }) })
}

async function build(plugins: Array<Plugin>, meta?: Parameters<typeof adapter>[0]) {
  const config: Config = {
    root: '.',
    input: './petStore.yaml',
    output: { path: './gen', write: false },
    adapter: adapter(meta),
    plugins,
  }
  const generation = new Generation(config)
  generation.resolve()
  const { diagnostics } = await generation.runPasses()
  return { generation, diagnostics, files: generation.fileManager.files.map((file) => file.path).toSorted() }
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

describe('template walk', () => {
  it('gives a plugin that is not defined with kit one default resolver', async () => {
    const { generation } = await build([{ meta: { name: 'plugin-core' } }])

    expect(generation.plugins.get('plugin-core')?.templates).toStrictEqual([])
    expect(readResolver({ build: generation, name: 'plugin-core', requirePlugin: generation.requirePlugin }).name('Pet')).toBe('pet')
    expect(readResolver({ build: generation, name: 'plugin-core', requirePlugin: generation.requirePlugin })).toBe(
      readResolver({ build: generation, name: 'plugin-core', requirePlugin: generation.requirePlugin }),
    )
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

  it('reads the resolver of another plugin with ctx.getResolver in a template and finalize', async () => {
    const seen: Array<string> = []
    const reader = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-reader' },
      setup: () => ({
        finalize(_files, ctx) {
          seen.push(`end:${ctx.getResolver('plugin-example').name('Pet')}`)
        },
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

  it('tags the resolver of a plugin without templates', async () => {
    const setTags = vi.spyOn(Resolver.prototype, 'setTags')
    const tags = [{ name: 'pet', parent: 'animals' }]
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-tags' },
      setup: () => ({ options: {}, resolver: { name: (name: string) => name } }),
    })()

    const { generation } = await build([plugin], { tags })

    expect(setTags.mock.contexts).toContain(readResolver({ build: generation, name: 'plugin-tags', requirePlugin: generation.requirePlugin }))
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

  it('builds ctx.printer once when the factory copies its context', async () => {
    const built: Array<unknown> = []
    const seen: Array<unknown> = []
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-printer-copy' },
      setup: () => ({
        printer(ctx) {
          const printer = { keys: Object.keys({ ...ctx }) }
          built.push(printer)
          return printer
        },
        templates: [
          defineTemplate({
            kind: 'Schema',
            render(_node, ctx) {
              seen.push(ctx.printer)
              return null
            },
          }),
        ],
      }),
    })()

    await build([plugin])

    expect(built).toHaveLength(1)
    expect(seen).toStrictEqual([built[0], built[0], built[0]])
  })

  it('gives a printer ctx.from() while JSX renders, and finalize ctx.getResolver(), without a warning', async () => {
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
        finalize(files, ctx) {
          seen.push(ctx.getResolver('plugin-refs').name(`End${files.length}`))
        },
      }),
    })()

    const { diagnostics, generation } = await build([plugin])
    const pet = generation.fileManager.files.find((file) => file.path.endsWith('pet.ts'))

    expect(diagnostics.filter((diagnostic) => diagnostic.severity !== 'info')).toStrictEqual([])
    // An object without properties prints as `''`, which `<Schema>` still renders.
    expect(seen).toStrictEqual([expect.stringMatching(/^Pet: ApiStore from .*gen\/store\.ts$/), 'Store: ', 'Unused: ', 'ApiEnd3'])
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
          code: 'KUBB_PLUGIN_WARNING',
          severity: 'warning',
          plugin: 'plugin-label',
          help: expect.stringContaining('Return JSX'),
          message: expect.stringContaining('"plugin-label Schema template" returned a value that is not JSX or a file'),
        }),
      )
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
              const code = [ast.factory.createText(`export type ${node.name} = [${String(store)}, typeof client]`)]
              return ast.factory.createFile({ ...ctx.file(node), imports: [store.import!, outside], sources: [ast.factory.createSource({ nodes: code })] })
            },
          }),
        ],
      }),
    })()

    const { generation } = await build([plugin])
    const pet = generation.fileManager.files.find((file) => file.path.endsWith('pet.ts'))

    expect(pet?.imports.map(({ path, root }) => ({ path, root }))).toStrictEqual([
      { path: expect.stringMatching(/store\.ts$/), root: pet?.path },
      { path: '/src/client', root: undefined },
    ])
  })
})
