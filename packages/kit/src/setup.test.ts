import { ast } from '@kubb/ast'
import {
  type Config,
  defineExtension as coreDefineExtension,
  defineParser,
  Diagnostics,
  Driver,
  Hookable,
  type KubbHooks,
  memoryStorage,
  type Plugin,
  type PluginVisitContext,
} from '@kubb/core'
import { createMockedAdapter } from '@kubb/core/mocks'
import { describe, expect, it } from 'vitest'
import {
  addMacro,
  addTemplate,
  file,
  from,
  getResolver,
  injectFile,
  kubbContext,
  memo,
  provide,
  requirePlugin,
  setOptions,
  tryUseKubb,
  useConfig,
  useKubb,
  useOptions,
  withContext,
} from './deprecated.ts'
import { defineExtension, definePlugin } from './extension.ts'
import { Resolver } from './resolver/resolver.ts'
import type { ResolverInput } from './resolver/types.ts'
import { defineTemplate } from './template.ts'

async function build(...plugins: Array<Plugin>) {
  const schemas = [ast.factory.createSchema({ type: 'object', name: 'pet', properties: [] })]
  const config: Config = {
    root: '.',
    input: './petStore.yaml',
    output: { path: './gen' },
    adapter: createMockedAdapter({ parse: async () => ({ node: ast.factory.createInput({ schemas, operations: [], meta: {} }), document: null }) }),
    plugins,
    storage: memoryStorage(),
  }
  const driver = new Driver(config, { hooks: new Hookable<KubbHooks>() })
  await driver.setup()
  const { diagnostics } = await driver.run()

  return { driver, problems: diagnostics.filter((diagnostic) => Diagnostics.isProblem(diagnostic)) }
}

const meta = { name: 'plugin-example' }
const template = defineTemplate({ kind: 'Schema', render: () => null })

describe('setup of a plugin', () => {
  it('registers every part it returns and skips the falsy ones, without a warning', async () => {
    const seen: Array<string> = []
    const handlers = false
    class SharedTypes {
      resolver(own: Resolver): Resolver {
        return new Resolver({ pluginName: meta.name, name: (name) => `Shared${own.name(name)}` })
      }
    }
    const plugin = defineExtension({
      kind: 'plugin',
      meta,
      setup: async () => ({
        options: { label: 'on' },
        resolver: { name: (name: string) => `B${name}` },
        macros: [handlers && { name: 'none' }, { name: 'describe', schema: (node: ast.SchemaNode) => ({ ...node, description: 'macro' }) }],
        printer: ({ options }: { options: object }) => `printer ${(options as { label: string }).label}`,
        templates: [
          handlers && template,
          defineTemplate({
            kind: 'Schema',
            render(node, ctx) {
              seen.push([ctx.resolver.name(node.name ?? ''), node.description, String(ctx.printer), JSON.stringify(ctx.options)].join(' '))
              return null
            },
          }),
        ],
        provides: { 'shared-types': new SharedTypes() } as never,
        files: [handlers && { baseName: 'none.ts', path: 'gen/none.ts' }, { baseName: 'client.ts', path: 'gen/client.ts' }],
      }),
    })

    const { driver, problems } = await build(plugin({ exclude: [{ type: 'tag', pattern: 'store' }] } as object))

    expect(problems).toStrictEqual([])
    expect(seen).toStrictEqual([expect.stringMatching(/^Bpet macro printer on .*"exclude":\[\{"type":"tag","pattern":"store"\}\].*"label":"on"/)])
    expect((getResolver('shared-types' as never, driver.memo) as Resolver).name('Pet')).toBe('SharedBPet')
    expect(driver.fileManager.files.map((file) => file.path)).toStrictEqual(['gen/client.ts'])
  })

  it('names every mistake in the returned object', async () => {
    const returned = {
      options: 'strict',
      resolver: [{ name: () => 'A' }],
      macros: Promise.resolve([]),
      templates: [false, template, { kind: 'Schema' }],
      provides: { types: {} },
      files: [''],
    }
    const { problems } = await build(defineExtension({ kind: 'plugin', meta, setup: () => returned as never })())

    expect(problems).toStrictEqual([
      expect.objectContaining({
        code: 'KUBB_INVALID_PLUGIN_OPTIONS',
        severity: 'error',
        message:
          '`setup` of "plugin-example" returned an object that Kubb cannot use: `options` must be an object, `resolver` must be one resolver, so merge a list with `Resolver.merge`, `macros` must be a list of macros, `templates[2].render` must be a function, `provides.types.resolver` must be a function, `files[0]` must be a file.',
      }),
    ])
  })

  it.each([
    [{ templates: [template], output: { path: 'example' }, resolvr: {} }, '`output`, `resolvr`, which is not a part'],
    [{ resolver: {}, files: [] }, '`resolver`, `files` without `options` or `templates`'],
  ])('warns when it reads parts as the options, for %j', async (returned, reason) => {
    const { driver, problems } = await build(defineExtension({ kind: 'plugin', meta, setup: () => returned as never })())

    expect(driver.plugins.get(meta.name)?.options).toMatchObject(returned)
    expect(problems.map(({ code, message }) => [code, message])).toStrictEqual([
      ['KUBB_PLUGIN_WARNING', expect.stringContaining(`returned ${reason}, so Kubb reads the whole object`)],
    ])
  })

  it('keeps options returned without `options`, also with an option named like a part', async () => {
    const returned = { output: { path: 'example' }, templates: './templates', resolver: 'own' }
    const { driver, problems } = await build(defineExtension({ kind: 'plugin', meta, setup: () => returned as never })())

    expect(driver.plugins.get(meta.name)?.options).toMatchObject(returned)
    expect(problems).toStrictEqual([])
  })

  it('merges a list in the `resolver` option and warns the user about it', async () => {
    const own = new Resolver({ pluginName: meta.name })
    const names: Array<string> = []
    const plugin = defineExtension({
      kind: 'plugin',
      meta,
      setup: ({ resolver: userResolver }: { resolver?: ResolverInput }) => {
        const resolver = Resolver.merge(own, userResolver)
        names.push(resolver.name('pet'))
        return { options: {}, resolver }
      },
    })

    const { problems } = await build(plugin({ resolver: [{ name: (name: string) => `A${name}` }, { name: (name: string) => `B${name}` }] }))

    expect(names).toStrictEqual(['Bpet'])
    expect(problems.map(({ code, message }) => [code, message])).toStrictEqual([
      ['KUBB_DEPRECATED', 'The `resolver` option of "plugin-example" is a list, which Kubb v6 removes.'],
    ])
  })

  it('runs the deprecated setup functions and `definePlugin` without a warning', async () => {
    const setup = () => {
      setOptions({ label: 'on' })
      injectFile({ baseName: 'client.ts', path: 'gen/client.ts' })
    }
    const old = definePlugin({
      meta,
      setup,
      hooks: {
        'kubb:plugin:setup'() {
          addMacro({ name: 'one' })
          addMacro({ name: 'two' })
        },
      },
    })
    const core = coreDefineExtension({ kind: 'plugin', meta: { name: 'plugin-core' }, setup })

    const { driver, problems } = await build(old(), core())

    expect(problems).toStrictEqual([])
    expect(driver.plugins.get(meta.name)?.options).toMatchObject({ label: 'on' })
    expect(driver.plugins.get('plugin-core')?.options).toMatchObject({ label: 'on' })
    expect(driver.fileManager.files.map((file) => file.path)).toStrictEqual(['gen/client.ts'])
  })

  it('runs the deprecated functions that find the plugin by themselves without a warning', async () => {
    const seen: Array<unknown> = []
    const old = defineExtension({
      kind: 'plugin',
      meta,
      setup(options, ctx) {
        seen.push(useOptions() === options, tryUseKubb() === ctx)
        provide('shared-types' as never, (() => getResolver(meta.name)) as never)
        addTemplate(
          defineTemplate({
            kind: 'Schema',
            render(node, ctx) {
              const store = new Map([['own', 1]])
              seen.push(memo(store, 'own', () => 2) === 1, useKubb<PluginVisitContext>() === ctx, requirePlugin(meta.name) === ctx.plugin)
              seen.push(memo('example:key', () => 1) === ctx.memo.get('example:key'), memo.get('example:key') === 1, !memo.has('example:other'))
              memo.set('example:other', 2)
              seen.push(file(node).path === ctx.file(node).path, `${from().resolver.name('pet')}` === ctx.resolver.name('pet'))
              seen.push(withContext(ctx, () => kubbContext.getStore()) === (ctx as unknown))
              seen.push(ctx.resolver.imports({ node, root: ctx.root, output: { path: 'example' } }).length === 0)
              return null
            },
          }),
          { renderer: null },
        )
      },
      hooks: {
        // Fires inside the walk of `clean`, with its context.
        'kubb:generate:schema': (_node, ctx) => void seen.push(useConfig() === ctx.config),
        'kubb:build:end': () => void seen.push(tryUseKubb() !== undefined),
      },
    })
    const clean = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-clean' },
      setup: () => ({
        templates: [
          defineTemplate({
            kind: 'Schema',
            render(_node, ctx) {
              seen.push(ctx.getResolver('shared-types' as never) === ctx.getResolver(meta.name))
              return null
            },
          }),
        ],
      }),
    })

    const { problems } = await build(clean(), old())
    // A test of a plugin can pass a `memo` without `get`.
    seen.push(withContext({ plugin: { name: meta.name }, memo: (_key: string, compute: () => unknown) => compute() }, () => memo('example:key', () => true)))

    expect(seen).toStrictEqual(Array(17).fill(true))
    expect(problems).toStrictEqual([])
  })
})

describe('defineExtension with the deprecated kind parser', () => {
  // A parser defined through kit returns its resolved options as `{ options }`.
  const parser = defineExtension({
    kind: 'parser',
    meta: { name: 'typescript' },
    setup: ({ extension = { '.ts': '' } }: { extension?: Record<`.${string}`, `.${string}` | ''> }) => ({ options: { extension } }),
    parse: (file: ast.FileNode, { options }: { options: { extension: Record<string, string> } }) => `${file.baseName} ${JSON.stringify(options.extension)}`,
  } as never) as unknown as (options?: object) => { parse(file: ast.FileNode): string }
  const file = ast.factory.createFile({ path: '/src/a.ts', baseName: 'a.ts', sources: [] })

  it('parses with the options its setup returned', () => {
    expect(parser().parse(file)).toBe('a.ts {".ts":""}')
    expect(parser({ extension: { '.ts': '.js' } }).parse(file)).toBe('a.ts {".ts":".js"}')
  })
})

describe('defineParser', () => {
  it('builds a parser that matches its extNames', () => {
    const parser = defineParser({ meta: { name: 'md' }, build: () => ({ extNames: ['.md'], parse: (file) => file.baseName }) })()
    const file = ast.factory.createFile({ path: '/src/a.md', baseName: 'a.md', sources: [] })

    expect(parser.match?.(file)).toBe(true)
    expect(parser.parse?.(file)).toBe('a.md')
  })
})
