import { ast, createPrinter, type FileNode, type OperationNode, type Printer, type PrinterFactoryOptions, type SchemaNode } from '@kubb/ast'
import { type Config, defineExtension as coreDefineExtension, Hookable, Driver, type KubbHooks, memoryStorage, type Plugin, useKubb } from '@kubb/core'
import { createMockedAdapter } from '@kubb/core/mocks'
import { describe, expect, it, vi } from 'vitest'
import { Code, File, Schema } from '@kubb/renderer-jsx'
import { jsx } from '@kubb/renderer-jsx/jsx-runtime'
import { slot } from './composables.ts'
import { addGenerator, addMacro, addTemplate, file, from, getResolver, provide, setPrinter, setResolver } from './deprecated.ts'
import { defineTemplate } from './template.ts'
import { defineExtension, definePlugin, type KitSetupContext } from './extension.ts'
import { Resolver } from './resolver/resolver.ts'
import type { PluginType, TemplateContext, PrinterContext } from './types.ts'

type SubtreePrinterOptions = PrinterFactoryOptions<'subtree', { depth: number }, string>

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
    parsers: [],
    adapter: adapter(meta),
    plugins,
    storage: memoryStorage(),
  }
  const driver = new Driver(config, { hooks: new Hookable<KubbHooks>() })
  await driver.setup()
  const { diagnostics } = await driver.run()
  return { driver, diagnostics, files: driver.fileManager.files.map((file) => file.path).sort() }
}

function examplePlugin(log: Array<string>, include?: Array<{ type: 'tag' | 'schemaName'; pattern: string }>) {
  return defineExtension({
    kind: 'plugin',
    meta: { name: 'plugin-example' },
    setup(options) {
      setResolver({ name: (name: string) => `Api${name}` })
      addMacro({ name: 'suffix', schema: (node: SchemaNode) => ({ ...node, description: 'macro' }) })
      addGenerator({
        name: 'example',
        match: (node: SchemaNode | OperationNode) => !('operationId' in node) || node.operationId !== 'getStore',
        schema(node: SchemaNode, ctx: TemplateContext) {
          log.push(`schema:${ctx.resolver.name(node.name ?? '')}:${node.description}`)
          return [ast.factory.createFile({ path: `gen/${ctx.resolver.name(node.name ?? '')}.ts`, baseName: 'x.ts', sources: [] })]
        },
        operation(node: OperationNode) {
          log.push(`operation:${node.operationId}`)
          return []
        },
        operations(nodes: Array<OperationNode>) {
          log.push(`operations:${nodes.map((node) => node.operationId).join(',')}`)
          return []
        },
      })
      if (include) this.setOptions({ ...options, include })
    },
  })()
}

describe('generatorVisitor', () => {
  it('passes the setup context as this, ctx and useKubb() to a kit plugin setup', async () => {
    const seen: Array<boolean> = []
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-this' },
      setup(_options, ctx) {
        seen.push(this === ctx && useKubb() === ctx)
      },
      hooks: {
        'kubb:plugin:setup'(ctx) {
          seen.push(this === ctx && useKubb() === ctx)
        },
      },
    })

    await build([plugin({})])

    expect(seen).toStrictEqual([true, true])
  })

  it('registers through setup context methods the same as the composables', async () => {
    const seen: Array<boolean> = []
    const template = defineTemplate({ kind: 'Schema', render: () => [] })
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-methods' },
      setup(_options, kubb) {
        kubb.setResolver({ name: (name: string) => `Api${name}` })
        kubb.addTemplate(template)
      },
      hooks: {
        'kubb:plugin:setup'(ctx) {
          seen.push(typeof ctx.addMacro === 'function')
        },
      },
    })

    const { driver } = await build([plugin({})])

    expect(seen).toStrictEqual([true])
    expect(
      (driver.memo.get(slot.templates('plugin-methods')) as Array<{ name: string; kind: string }>).map(({ name, kind }) => `${name}:${kind}`),
    ).toStrictEqual(['plugin-methods Schema template:Schema'])
    expect(getResolver('plugin-methods', driver.memo).name('Pet')).toBe('ApiPet')
  })

  it('keeps the user options when a kit plugin setup sets none', async () => {
    const template = defineTemplate({ kind: 'Schema', render: () => [] })
    const plugin = defineExtension<PluginType<'plugin-void', { include?: Array<{ type: 'schemaName'; pattern: string }> }>>({
      kind: 'plugin',
      meta: { name: 'plugin-void' },
      setup() {
        addTemplate(template)
      },
    })

    const { driver } = await build([plugin({ include: [{ type: 'schemaName', pattern: '^Pet$' }] })])

    expect(driver.memo.get(slot.templates('plugin-void'))).toHaveLength(1)
    expect(driver.plugins.get('plugin-void')?.options).toMatchObject({
      include: [{ type: 'schemaName', pattern: '^Pet$' }],
      output: { path: '.', mode: 'directory' },
    })
  })

  it('keeps setup context methods the context already has', () => {
    const spy = vi.fn()
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-mocked' },
      setup(_options, kubb) {
        kubb.addTemplate(defineTemplate({ kind: 'Schema', render: () => [] }))
      },
    })({})
    const ctx = { plugin: { name: 'plugin-mocked' }, memo: { set: vi.fn() }, addTemplate: spy } as unknown as KitSetupContext

    plugin.setup?.call(ctx, {}, ctx)

    expect(spy).toHaveBeenCalledOnce()
    expect(ctx.setResolver).toBeTypeOf('function')
  })

  it('runs macros, the resolver, match and every generator kind', async () => {
    const log: Array<string> = []

    const { diagnostics, files } = await build([examplePlugin(log)])

    expect(diagnostics.filter((diagnostic) => diagnostic.severity !== 'info')).toStrictEqual([
      expect.objectContaining({
        code: 'KUBB_DEPRECATED',
        message: 'Plugin "plugin-example" uses APIs that Kubb v6 removes: `setResolver`, `addMacro`, `addGenerator`.',
        help: expect.stringContaining('turn its generators into templates with `defineTemplate`, and return `{ resolver, macros, templates }` from `setup`.'),
      }),
    ])
    expect(log).toStrictEqual(['schema:ApiPet:macro', 'schema:ApiStore:macro', 'schema:ApiUnused:macro', 'operation:getPet', 'operations:getPet,getStore'])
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
      setup(options) {
        addMacro({
          name: 'retag',
          operation: (node: OperationNode) => {
            log.push(`macro:${node.operationId}`)
            return node.operationId === 'getPet' ? { ...node, tags: ['moved'] } : node
          },
        })
        addGenerator({
          name: 'retag',
          schema: (node: SchemaNode) => [ast.factory.createFile({ path: `gen/${node.name}.ts`, baseName: 'x.ts', sources: [] })],
          operation(node: OperationNode) {
            log.push(`operation:${node.operationId}:${node.tags.join(',')}`)
            return []
          },
        })
        this.setOptions({ ...options, include: [{ type: 'tag', pattern: '^moved$' }] })
      },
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
      setup(options) {
        addMacro({
          name: 'fails',
          operation: (node: OperationNode) => {
            if (node.operationId === 'getPet') throw new Error('retag failed')
            return node
          },
        })
        addTemplate(defineTemplate({ kind: 'Schema', render: () => null }))
        this.setOptions({ ...options, include: [{ type: 'tag', pattern: '^pet$' }] })
      },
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
      setup(options) {
        addGenerator({
          name: 'referenced',
          schema: (node: SchemaNode) => [ast.factory.createFile({ path: `gen/${node.name}.ts`, baseName: 'x.ts', sources: [] })],
        })
        this.setOptions({ ...options, include: [{ type: 'schemaName', pattern: '^Pet$' }], exclude: [{ type: 'schemaName', pattern: '^Unused$' }] })
      },
    })()

    const { files } = await build([plugin])

    expect(files).toStrictEqual(['gen/Pet.ts', 'gen/Store.ts'])
  })

  it('follows a reference a macro adds to a kept schema', async () => {
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-macro-ref' },
      setup(options) {
        addMacro({
          name: 'link',
          schema: (node: SchemaNode) =>
            node.name === 'Store' ? { ...node, properties: [ast.factory.createProperty({ name: 'unused', required: false, schema: ref('Unused') })] } : node,
        })
        addGenerator({
          name: 'macro-ref',
          schema: (node: SchemaNode) => [ast.factory.createFile({ path: `gen/${node.name}.ts`, baseName: 'x.ts', sources: [] })],
        })
        this.setOptions({ ...options, include: [{ type: 'schemaName', pattern: '^Pet$' }] })
      },
    })()

    const { files } = await build([plugin])

    expect(files).toStrictEqual(['gen/Pet.ts', 'gen/Store.ts', 'gen/Unused.ts'])
  })

  it('drops the schemas only an excluded schema references', async () => {
    const filesFor = async (pattern: string) => {
      const plugin = defineExtension({
        kind: 'plugin',
        meta: { name: 'plugin-exclude' },
        setup(options) {
          addGenerator({
            name: 'exclude',
            schema: (node: SchemaNode) => [ast.factory.createFile({ path: `gen/${node.name}.ts`, baseName: 'x.ts', sources: [] })],
          })
          this.setOptions({ ...options, exclude: [{ type: 'schemaName', pattern }] })
        },
      })()
      return (await build([plugin])).files
    }

    expect(await filesFor('^Pet$')).toStrictEqual(['gen/Unused.ts'])
    expect(await filesFor('^Store$')).toStrictEqual(['gen/Pet.ts', 'gen/Unused.ts'])
  })

  it('keeps one template per generator handler and the resolver in memo', async () => {
    const { driver } = await build([examplePlugin([])])

    expect(driver.memo.get(slot.templates('plugin-example'))).toHaveLength(3)
    expect(getResolver('plugin-example', driver.memo).name('Pet')).toBe('ApiPet')
    expect(getResolver('plugin-missing', driver.memo).name('Pet')).toBe('pet')
    expect(getResolver('plugin-missing', driver.memo)).toBe(getResolver('plugin-missing', driver.memo))
  })

  it('reads the running hook memo in getResolver(name) inside a generator and kubb:plugins:end', async () => {
    const seen: Array<string> = []
    const reader = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-reader' },
      hooks: {
        'kubb:plugins:end'() {
          seen.push(`end:${getResolver('plugin-example').name('Pet')}`)
        },
      },
      setup() {
        addTemplate(
          defineTemplate({
            kind: 'Schema',
            render(node) {
              if (node.name === 'Pet') seen.push(`schema:${getResolver('plugin-example').name('Pet')}`)
              return null
            },
          }),
        )
      },
    })()

    await build([examplePlugin([]), reader])

    expect(seen).toStrictEqual(['schema:ApiPet', 'end:ApiPet'])
  })

  it('throws KUBB_PLUGIN_NOT_FOUND from getResolver(name) for a plugin the config does not have', async () => {
    const reader = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-typo' },
      setup() {
        addTemplate(
          defineTemplate({
            kind: 'Schema',
            render() {
              getResolver('plugin-exampel')
              return null
            },
          }),
        )
      },
    })()

    const { diagnostics } = await build([examplePlugin([]), reader])

    expect(diagnostics).toContainEqual(expect.objectContaining({ code: 'KUBB_PLUGIN_NOT_FOUND', message: expect.stringContaining('plugin-exampel') }))
  })

  it('gives a setup that reads a provided name before its provider the default resolver, without failing', async () => {
    const seen: Array<string> = []
    const early = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-early-reader' },
      setup() {
        seen.push((getResolver('shared-types' as never) as Resolver).pluginName)
      },
    })()
    const provider = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-provider' },
      setup() {
        provide('shared-types' as never, (() => new Resolver({ pluginName: 'plugin-provider' })) as never)
      },
    })()

    const { diagnostics } = await build([early, provider])

    expect(seen).toStrictEqual(['shared-types'])
    expect(diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toStrictEqual([])
  })

  it('throws KUBB_PLUGIN_NOT_FOUND after setup for a name that setup already cached a default resolver for', async () => {
    const reader = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-ghost-reader' },
      setup() {
        getResolver('plugin-ghost')
        addTemplate(
          defineTemplate({
            kind: 'Schema',
            render() {
              getResolver('plugin-ghost')
              return null
            },
          }),
        )
      },
    })()

    const { diagnostics } = await build([examplePlugin([]), reader])

    expect(diagnostics).toContainEqual(expect.objectContaining({ code: 'KUBB_PLUGIN_NOT_FOUND', message: expect.stringContaining('plugin-ghost') }))
  })

  it('warns when setResolver replaces a default resolver another plugin already read', async () => {
    const early = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-early' },
      setup() {
        getResolver('plugin-example')
      },
    })()

    const { diagnostics } = await build([early, examplePlugin([])])

    expect(diagnostics).toContainEqual(
      expect.objectContaining({ severity: 'warning', message: expect.stringContaining('The resolver of "plugin-example" was read with `getResolver`') }),
    )
  })

  it("runs templates of a plugin defined with kit's definePlugin", async () => {
    const log: Array<string> = []
    const plugin = definePlugin({
      meta: { name: 'plugin-define' },
      setup() {
        addTemplate(
          defineTemplate({
            kind: 'Schema',
            render(node) {
              log.push(node.name ?? '')
              return []
            },
          }),
        )
      },
    })()

    await build([plugin])

    expect(log).toStrictEqual(['Pet', 'Store', 'Unused'])
  })

  it('rejects kit composables in a plugin defined with core defineExtension', async () => {
    const plugin = coreDefineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-core' },
      setup() {
        addTemplate(defineTemplate({ kind: 'Schema', render: () => null }))
      },
    })()

    const { diagnostics } = await build([plugin])

    expect(diagnostics).toContainEqual(
      expect.objectContaining({ severity: 'error', message: expect.stringContaining('`addTemplate()` was called for plugin "plugin-core"') }),
    )
  })

  it('rejects a setup-only kit composable inside a template', async () => {
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-late' },
      setup() {
        addTemplate(
          defineTemplate({
            kind: 'Schema',
            render() {
              addTemplate(defineTemplate({ kind: 'Schema', render: () => null }))
              return null
            },
          }),
        )
      },
    })()

    const { diagnostics } = await build([plugin])

    expect(diagnostics).toContainEqual(
      expect.objectContaining({ severity: 'error', message: expect.stringContaining('`addTemplate()` runs only in `setup` or `kubb:plugin:setup`') }),
    )
  })

  it('runs a plugin visit hook after the kit visitor', async () => {
    const log: Array<string> = []
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-own' },
      setup() {
        addTemplate(
          defineTemplate({
            kind: 'Schema',
            render(node) {
              log.push(`template:${node.name}`)
              return []
            },
          }),
        )
      },
      hooks: {
        'kubb:plugin:visit:schema'(node) {
          log.push(`hook:${node.name}`)
        },
      },
    })()

    await build([plugin])

    expect(log.slice(0, 2)).toStrictEqual(['template:Pet', 'hook:Pet'])
  })

  it('tags the memo resolver of a plugin without generators', async () => {
    const setTags = vi.spyOn(Resolver.prototype, 'setTags')
    const tags = [{ name: 'pet', parent: 'animals' }]
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-tags' },
      setup() {
        setResolver({ name: (name: string) => name })
      },
    })()

    const { driver } = await build([plugin], { tags })

    expect(setTags.mock.contexts).toContain(getResolver('plugin-tags', driver.memo))
    expect(setTags).toHaveBeenCalledWith(tags)
    setTags.mockRestore()
  })

  it('builds ctx.printer once per build and once per matching override', async () => {
    const built: Array<unknown> = []
    const seen: Array<[string, unknown]> = []
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-printer' },
      setup(options) {
        setPrinter((ctx) => {
          const printer = { label: (ctx.options as { label?: string }).label }
          built.push(printer)
          return printer
        })
        addTemplate(
          defineTemplate({
            kind: 'Schema',
            render(node, ctx) {
              seen.push([node.name ?? '', ctx.printer])
              return null
            },
          }),
        )
        this.setOptions({ ...options, override: [{ type: 'schemaName', pattern: '^Pet$', options: { label: 'pet' } }] })
      },
    })()

    await build([plugin])

    expect(built).toStrictEqual([{ label: 'pet' }, { label: undefined }])
    expect(seen.map(([name, printer]) => [name, built.indexOf(printer)])).toStrictEqual([
      ['Pet', 0],
      ['Store', 0],
      ['Unused', 1],
    ])
  })

  it('runs generators, the printer factory, kubb:generate:* listeners and own visit hooks with this === ctx === useKubb()', async () => {
    const seen: Array<string> = []
    const check = (label: string, self: unknown, ctx: unknown) => {
      if (self === ctx && useKubb() === ctx) seen.push(label)
    }
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-context' },
      hooks: {
        'kubb:generate:schema'(_node, ctx) {
          if (ctx.plugin.name === 'plugin-context') check('generate:schema', this, ctx)
        },
        'kubb:plugin:visit:end'(ctx) {
          check('visit:end', this, ctx)
        },
      },
      setup() {
        setPrinter(function (this: PrinterContext, ctx) {
          check('printer', this, ctx)
          return {}
        })
        addGenerator({
          name: 'context',
          match(node, ctx) {
            if (('name' in node && node.name === 'Pet') || ('operationId' in node && node.operationId === 'getPet')) check('match', this, ctx)
            return true
          },
          schema(node, ctx) {
            if (node.name === 'Pet') check('schema', this, ctx)
            return null
          },
          operation(node, ctx) {
            if (node.operationId === 'getPet') check('operation', this, ctx)
            return null
          },
          operations(_nodes, ctx) {
            check('operations', this, ctx)
            return null
          },
        })
      },
    })()

    const { diagnostics } = await build([plugin])

    expect(diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toStrictEqual([])
    expect(seen).toStrictEqual([
      'printer',
      'match',
      'schema',
      'generate:schema',
      'generate:schema',
      'generate:schema',
      'match',
      'operation',
      'operations',
      'visit:end',
    ])
  })

  it('gives templates the same file and from through ctx, this and the composables', async () => {
    const paths: Array<Array<string>> = []
    const imports: Array<Array<string | undefined>> = []
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-file' },
      setup() {
        addTemplate(
          defineTemplate({
            kind: 'Schema',
            render(node, ctx) {
              paths.push([ctx.file(node).path, this.file(node).path, file(node).path])
              imports.push([ctx.from().resolver.name(node.name!).import?.path, from().resolver.name(node.name!).import?.path])
              return null
            },
          }),
        )
      },
    })({ output: { path: 'models', mode: 'directory' } })

    await build([plugin])

    expect(paths).toHaveLength(3)
    for (const [fromCtx, fromThis, fromComposable] of paths) {
      expect(fromThis).toBe(fromCtx)
      expect(fromComposable).toBe(fromCtx)
      expect(fromCtx).toContain('models')
    }
    expect(imports).toHaveLength(3)
    for (const [fromCtx, fromComposable] of imports) {
      expect(fromCtx).toContain('models')
      expect(fromComposable).toBe(fromCtx)
    }
  })

  it('leaves ctx.printer undefined without setPrinter', async () => {
    const printers: Array<unknown> = []
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-no-printer' },
      setup() {
        addTemplate(
          defineTemplate({
            kind: 'Schema',
            render(_node, ctx) {
              printers.push(ctx.printer)
              return null
            },
          }),
        )
      },
    })()

    await build([plugin])

    expect(printers).toStrictEqual([undefined, undefined, undefined])
  })

  it('gives printer handlers from() and passes transform options to the whole subtree', async () => {
    const seen: Array<string> = []
    const printer = createPrinter<SubtreePrinterOptions>((options) => ({
      name: 'subtree',
      options,
      nodes: {
        object(node, ctx) {
          return node.properties.map((property) => ctx!.transform(property.schema, { depth: this.options.depth + 1 })).join(',')
        },
        ref(node) {
          const ref = from().resolver.name(node.name ?? '')
          seen.push(`${ref.name}:${this.options.depth}:${ref.import ? 'import' : 'none'}`)
          return ref.name
        },
      },
    }))
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-subtree' },
      setup() {
        setResolver({ name: (name: string) => `Api${name}` })
        setPrinter(() => printer({ depth: 0 }))
        addTemplate(
          defineTemplate({
            kind: 'Schema',
            render(node, ctx) {
              if (node.name === 'Pet') (ctx.printer as Printer<SubtreePrinterOptions>).print(node)
              return null
            },
          }),
        )
      },
    })()

    const { diagnostics } = await build([plugin])

    expect(diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toStrictEqual([])
    expect(seen).toStrictEqual(['ApiStore:1:import'])
  })

  it('gives a printer ctx.from() while JSX renders, and every hook ctx.getResolver(), without a warning', async () => {
    const seen: Array<string> = []
    type RefPrinterOptions = PrinterFactoryOptions<'refs', Pick<PrinterContext, 'from'>, string>
    const printer = createPrinter<RefPrinterOptions>((options) => ({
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
        'kubb:setup:end'() {
          seen.push('setup:end')
        },
        'kubb:build:start'(_payload, ctx) {
          seen.push(ctx.getResolver('plugin-refs').name('Start'))
        },
        'kubb:plugin:visit:end'(ctx) {
          seen.push(ctx.getResolver('plugin-refs').name('Pet'))
        },
        'kubb:plugins:end'({ files }, ctx) {
          seen.push(ctx.getResolver('plugin-refs').name(`End${files.length}`))
        },
      },
    })()

    const { diagnostics, driver } = await build([plugin])
    const pet = driver.fileManager.files.find((file) => file.path.endsWith('pet.ts'))
    // Kubb before 5.45.0 passes no `ctx`, so a hook that does not read it keeps working there.
    const withoutContext = plugin.hooks?.['kubb:setup:end'] as (() => void) | undefined
    withoutContext?.()

    expect(diagnostics.filter((diagnostic) => diagnostic.severity !== 'info')).toStrictEqual([])
    expect(seen).toStrictEqual(['ApiStart', expect.stringMatching(/^Pet: ApiStore from .*gen\/store\.ts$/), 'ApiPet', 'ApiEnd3', 'setup:end'])
    // With the file as its `root`, the import is written relative to it.
    expect(pet?.imports).toEqual([expect.objectContaining({ path: expect.stringMatching(/gen\/store\.ts$/), root: pet?.path })])
  })

  describe('templates', () => {
    it('names the plugin and kind when a template returns something that is not JSX or a file', async () => {
      const plugin = defineExtension({
        kind: 'plugin',
        meta: { name: 'plugin-label' },
        setup() {
          addTemplate(defineTemplate({ kind: 'Schema', render: () => 'export type Pet = {}' }))
        },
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
        setup() {
          addTemplate(new PetTemplate())
        },
      })()

      const { files } = await build([plugin])

      expect(files).toStrictEqual(['gen/Pet.ts'])
    })

    it('writes JSX and AST files from templates, after the generators registered before them', async () => {
      const log: Array<string> = []
      const plugin = defineExtension({
        kind: 'plugin',
        meta: { name: 'plugin-templates' },
        setup() {
          addGenerator({ name: 'legacy', schema: (node: SchemaNode) => (log.push(`generator:${node.name}`), null) })
          addTemplate(
            defineTemplate({
              kind: 'Schema',
              render(node) {
                log.push(`schema:${node.name}`)
                return jsx(File, {
                  baseName: `${node.name}.ts`,
                  path: `gen/${node.name}.ts`,
                  children: jsx(Code, { name: node.name ?? '', children: `export type ${node.name} = {}` }),
                })
              },
            }),
          )
          addTemplate(
            defineTemplate({
              kind: 'Operation',
              render: (node) => ast.factory.createFile({ baseName: `${node.operationId}.ts`, path: `gen/${node.operationId}.ts`, sources: [] }),
            }),
          )
          addTemplate(
            defineTemplate({
              kind: 'Operations',
              render: (node) =>
                [ast.factory.createFile({ baseName: 'index.ts', path: 'gen/index.ts', sources: [] })].filter(() => node.operations.length === 2),
            }),
          )
        },
      })()

      const { files, diagnostics } = await build([plugin])

      expect(diagnostics.filter((diagnostic) => diagnostic.severity !== 'info').map((diagnostic) => diagnostic.code)).toStrictEqual(['KUBB_DEPRECATED'])
      expect(log.slice(0, 2)).toStrictEqual(['generator:Pet', 'schema:Pet'])
      expect(files).toStrictEqual(['gen/Pet.ts', 'gen/Store.ts', 'gen/Unused.ts', 'gen/getPet.ts', 'gen/getStore.ts', 'gen/index.ts'])
    })
  })

  describe('deprecated renderer', () => {
    it('writes JSX from a generator with renderer: null', async () => {
      const plugin = defineExtension({
        kind: 'plugin',
        meta: { name: 'plugin-renderer' },
        setup() {
          addGenerator({ name: 'jsx', renderer: null, schema: (node) => jsx(File, { baseName: `${node.name}.ts`, path: `gen/${node.name}.ts` }) })
        },
      })()

      const { files } = await build([plugin])

      expect(files).toContain('gen/Pet.ts')
    })

    it('keeps the files of a custom renderer that empties them on dispose', async () => {
      const renderer = () => {
        const files: Array<FileNode> = []
        return {
          async render(name: unknown) {
            files.push(ast.factory.createFile({ baseName: `${name as string}.txt`, path: `gen/${name as string}.txt`, sources: [] }))
          },
          files,
          [Symbol.dispose]: () => void files.splice(0),
        }
      }
      const plugin = defineExtension({
        kind: 'plugin',
        meta: { name: 'plugin-renderer' },
        setup() {
          addTemplate(defineTemplate({ kind: 'Schema', render: (node) => node.name }), { renderer })
        },
      })()

      const { files } = await build([plugin])

      expect(files).toContain('gen/Pet.txt')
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
