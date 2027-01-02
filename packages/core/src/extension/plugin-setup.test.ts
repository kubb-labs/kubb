import path from 'node:path'
import { ast } from '@kubb/ast'
import { describe, expect, it } from 'vitest'
import { Generation, createMockedAdapter } from '../testing.ts'
import type { Config } from '../config/config.ts'
import { Diagnostics } from '../diagnostics/diagnostics.ts'
import { Resolver } from '../resolver/resolver.ts'
import type { ResolverInput } from '../resolver/resolver-options.ts'
import { defineExtension } from './extension.ts'
import type { Plugin, Template } from './plugin.ts'

async function build(...plugins: Array<Plugin>) {
  const schemas = [ast.factory.createSchema({ type: 'object', name: 'pet', properties: [] })]
  const config: Config = {
    root: '.',
    input: './petStore.yaml',
    output: { path: './gen', write: false },
    adapter: createMockedAdapter({ parse: async () => ({ node: ast.factory.createInput({ schemas, operations: [], meta: {} }) }) }),
    plugins,
  }
  const generation = new Generation(config)
  generation.resolve()
  const { diagnostics } = await generation.runPasses()

  return { generation, problems: diagnostics.filter((diagnostic) => Diagnostics.isProblem(diagnostic)) }
}

const meta = { name: 'plugin-example' }
const template: Template = { kind: 'Schema', render: () => null }

describe('setup of a plugin', () => {
  it('registers every part it returns and skips the falsy ones, without a warning', async () => {
    const seen: Array<string> = []
    const handlers = false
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
          {
            kind: 'Schema',
            render(node, ctx) {
              seen.push([ctx.resolver.name(node.name ?? ''), node.description, String(ctx.printer), JSON.stringify(ctx.options)].join(' '))
              return null
            },
          },
        ],
        files: [handlers && { baseName: 'none.ts', path: 'gen/none.ts' }, { baseName: 'client.ts', path: 'gen/client.ts' }],
      }),
    })

    const { generation, problems } = await build(plugin({ exclude: [{ type: 'tag', pattern: 'store' }] }))

    expect(problems).toStrictEqual([])
    expect(seen).toStrictEqual([expect.stringMatching(/^Bpet macro printer on .*"exclude":\[\{"type":"tag","pattern":"store"\}\].*"label":"on"/)])
    expect(generation.fileManager.files.map((file) => file.path)).toStrictEqual(['gen/client.ts'])
  })

  it.each([{ types: { resolver: (own: Resolver) => own, priority: 1 } }, { types: false }, 'types'])(
    'ignores `provides` of a plugin that also supports Kubb 5, for %j',
    async (provides) => {
      const { problems } = await build(defineExtension({ kind: 'plugin', meta, setup: () => ({ templates: [template], provides: provides as never }) })())

      expect(problems).toStrictEqual([])
    },
  )

  it.each(['from', 'getResolver'] as const)('names the plugin to update when it reads a shared name of Kubb 5 with ctx.%s', async (member) => {
    const provider = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-ts' },
      setup: () => ({ templates: [template], provides: { types: { resolver: (own) => own } } }),
    })
    const reader = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-client' },
      setup: () => ({
        templates: [
          {
            kind: 'Schema',
            render(_node, ctx) {
              ctx[member]('types')
              return null
            },
          },
        ],
      }),
    })

    const { problems } = await build(provider(), reader())

    expect(problems).toStrictEqual([
      expect.objectContaining({
        code: 'KUBB_PLUGIN_NOT_FOUND',
        severity: 'error',
        plugin: 'plugin-client',
        message: '"plugin-client" needs "types", which is not a plugin in your Kubb config.',
        help: 'Update "plugin-client" to a version that supports Kubb 6, where plugins no longer share a resolver under a name such as "types". If "types" is a plugin, add it to the `plugins` array in kubb.config.ts.',
      }),
    ])
  })

  it('accepts a plugin with only finalize, and adds the files it returns', async () => {
    const plugin = defineExtension({
      kind: 'plugin',
      meta,
      setup: () => ({
        finalize: (files, ctx) => [
          { baseName: 'index.ts', path: `${ctx.root}/index.ts`, sources: [], imports: [], exports: [], meta: { count: files.length } },
        ],
      }),
    })()

    const { generation, problems } = await build(plugin)

    expect(problems).toStrictEqual([])
    expect(generation.fileManager.files).toMatchObject([{ baseName: 'index.ts', meta: { count: 0 } }])
  })

  it('gives the barrel of a plugin with its own resolver the banner of the plugin, without a warning', async () => {
    const file = ast.factory.createFile({
      path: path.resolve('gen/types/pet.ts'),
      baseName: 'pet.ts',
      meta: { pluginName: meta.name },
      sources: [ast.factory.createSource({ name: 'Pet', export: true, nodes: [ast.factory.createText('export const Pet = null')] })],
      imports: [],
      exports: [],
    })
    const plugin = defineExtension({
      kind: 'plugin',
      meta,
      setup: () => ({
        options: { output: { path: 'types', mode: 'directory', banner: '// header', barrel: { type: 'named' } } },
        resolver: { name: (name: string) => `${name}Type` },
        files: [file],
      }),
    })()

    const { generation, problems } = await build(plugin)

    expect(problems).toStrictEqual([])
    expect(generation.fileManager.files.find((item) => item.baseName === 'index.ts')).toMatchObject({ banner: '// header', exports: [{ path: './pet.ts' }] })
  })

  it('fails for a plugin of Kubb 5 with hook listeners, instead of dropping them', async () => {
    const definition = { kind: 'plugin', meta, hooks: { 'kubb:plugins:done'() {} } } as const
    const plugin = defineExtension(definition)

    const error = await build(plugin()).catch((caught: unknown) => caught)

    expect(Diagnostics.from(error)).toMatchObject({
      code: Diagnostics.code.invalidPluginOptions,
      message: 'Plugin "plugin-example" has `hooks`, so it was built for Kubb 5.',
    })
  })

  it('names every mistake in the returned object', async () => {
    const returned = {
      options: 'strict',
      resolver: [{ name: () => 'A' }],
      macros: Promise.resolve([]),
      templates: [false, template, { kind: 'Schema' }],
      files: [''],
    }
    const { problems } = await build(defineExtension({ kind: 'plugin', meta, setup: () => returned as never })())

    expect(problems).toStrictEqual([
      expect.objectContaining({
        code: 'KUBB_INVALID_PLUGIN_OPTIONS',
        severity: 'error',
        message:
          '`setup` of "plugin-example" returned an object that Kubb cannot use: `options` must be an object, `resolver` must be one resolver, so merge a list with `Resolver.merge`, `macros` must be a list of macros, `templates[2].render` must be a function, `files[0]` must be a file.',
      }),
    ])
  })

  it.each([
    [{ templates: [template], output: { path: 'example' }, resolvr: {} }, '`output`, `resolvr` is not a part'],
    [{ resolver: {}, macros: [] }, 'it has no `options`, `templates`, `files` or `finalize`'],
    ['strict', 'it is not an object'],
  ])('fails when setup returns something other than parts, for %j', async (returned, reason) => {
    const { problems } = await build(defineExtension({ kind: 'plugin', meta, setup: () => returned as never })())

    expect(problems).toStrictEqual([
      expect.objectContaining({
        code: 'KUBB_INVALID_PLUGIN_OPTIONS',
        severity: 'error',
        plugin: meta.name,
        message: `\`setup\` of "plugin-example" returned an object that Kubb cannot use: ${reason}.`,
      }),
    ])
  })

  it('fails for a list in the `resolver` option, and says how to merge it', async () => {
    const own = new Resolver({ pluginName: meta.name })
    const plugin = defineExtension({
      kind: 'plugin',
      meta,
      setup: ({ resolver }: { resolver?: ResolverInput }) => ({ options: {}, resolver: Resolver.merge(own, resolver) }),
    })

    const { problems } = await build(plugin({ resolver: [{ name: (name: string) => `A${name}` }] as never }))

    expect(problems).toStrictEqual([
      expect.objectContaining({
        code: 'KUBB_INVALID_PLUGIN_OPTIONS',
        message: 'The resolver of "plugin-example" got a list to merge.',
        help: 'Pass one resolver: `Resolver.merge(...list)`. Import `Resolver` from `kubb/kit`.',
      }),
    ])
  })
})
