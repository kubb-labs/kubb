import { ast, type OperationNode, type SchemaNode } from '@kubb/ast'
import { type Config, createKubb, Hookable, type KubbHooks, memoryStorage, type Plugin, setOptions } from '@kubb/core'
import { createMockedAdapter } from '@kubb/core/mocks'
import { describe, expect, it } from 'vitest'
import { addTemplate, setPrinter } from './composables.ts'
import { defineExtension } from './defineExtension.ts'
import { defineTemplate } from './defineTemplate.ts'
import type { Template } from './types.ts'

type Options = { suspense?: boolean; status?: number }
type Seen = { id: string; variant: string } & Options

async function build({ schemas = [], operations = [] }: { schemas?: Array<SchemaNode>; operations?: Array<OperationNode> }, plugin: Plugin) {
  const config: Config = {
    root: '.',
    input: './petStore.yaml',
    output: { path: './gen' },
    parsers: [],
    reporters: [],
    adapter: createMockedAdapter({ parse: async () => ast.factory.createInput({ schemas, operations }) }),
    plugins: [plugin],
    storage: memoryStorage(),
  }
  return createKubb(config, { hooks: new Hookable<KubbHooks>() }).build()
}

function variantsPlugin(options: Record<string, unknown>, templates: Array<Template>, setup?: () => void): Plugin {
  return defineExtension({
    kind: 'plugin',
    meta: { name: 'variants-plugin' },
    hooks: {
      'kubb:plugin:setup'() {
        setOptions({ output: { path: '.' }, exclude: [], override: [], ...options } as never)
        setup?.()
        for (const template of templates) addTemplate(template)
      },
    },
  })()
}

const operation = (operationId: string) =>
  ast.factory.createOperation({ operationId, method: 'GET', path: `/${operationId}`, parameters: [], responses: [], tags: [] })

const operations = [operation('listPets'), operation('getPet')]

// One operation template with a `suspense` variant for `listPets`, which records every render.
async function run(options: Record<string, unknown>): Promise<Array<Seen>> {
  const seen: Array<Seen> = []
  const template = defineTemplate({
    kind: 'Operation',
    variants: {
      suspense: ({ node, options }) => node.operationId === 'listPets' && (options as Options).suspense !== false,
    },
    render(node, ctx) {
      const { suspense, status } = ctx.options as Options
      seen.push({ id: node.operationId, variant: ctx.variant, ...(suspense === undefined ? {} : { suspense }), ...(status === undefined ? {} : { status }) })
      return null
    },
  })
  await build({ operations }, variantsPlugin(options, [template]))
  return seen
}

describe('generatorVisitor variants', () => {
  it('renders a template without variants once, as default', async () => {
    const seen: Array<string> = []
    const template = defineTemplate({
      kind: 'Operation',
      render(node, ctx) {
        seen.push(`${node.operationId}:${ctx.variant}`)
        return null
      },
    })
    await build({ operations }, variantsPlugin({}, [template]))

    expect(seen).toEqual(['listPets:default', 'getPet:default'])
  })

  it('renders default, then each variant whose function returns true', async () => {
    expect(await run({})).toEqual([
      { id: 'listPets', variant: 'default' },
      { id: 'listPets', variant: 'suspense' },
      { id: 'getPet', variant: 'default' },
    ])
  })

  it('reads the node options in a variant function, after override', async () => {
    const seen = await run({ override: [{ type: 'operationId', pattern: 'listPets', options: { suspense: false } }] })

    expect(seen.map(({ id, variant }) => `${id}:${variant}`)).toEqual(['listPets:default', 'getPet:default'])
  })

  it('skips a variant that exclude names, and keeps the others', async () => {
    const withoutSuspense = await run({ exclude: [{ type: 'variant', pattern: 'suspense' }] })
    const withoutDefault = await run({ exclude: [{ type: 'variant', pattern: '^default$' }] })

    expect(withoutSuspense.map(({ id, variant }) => `${id}:${variant}`)).toEqual(['listPets:default', 'getPet:default'])
    expect(withoutDefault.map(({ id, variant }) => `${id}:${variant}`)).toEqual(['listPets:suspense'])
  })

  it('keeps every operation and only the variants that include names', async () => {
    const seen = await run({ include: [{ type: 'variant', pattern: 'suspense' }] })

    expect(seen.map(({ id, variant }) => `${id}:${variant}`)).toEqual(['listPets:suspense'])
  })

  it('merges a variant override over the node override', async () => {
    const seen = await run({
      override: [
        { type: 'operationId', pattern: 'listPets', options: { status: 200 } },
        { type: 'variant', pattern: 'suspense', options: { suspense: true } },
      ],
    })

    expect(seen).toEqual([
      { id: 'listPets', variant: 'default', status: 200 },
      { id: 'listPets', variant: 'suspense', status: 200, suspense: true },
      { id: 'getPet', variant: 'default' },
    ])
  })

  it('adds the variants of the plugin option to the nodes its filter matches', async () => {
    const seen = await run({
      suspense: false,
      variants: [
        { type: 'operationId', pattern: 'getPet', variants: { error: { options: { status: 500 } }, empty: {} } },
        { type: 'operationId', pattern: 'Pet', variants: { error: { options: { status: 400 } } } },
      ],
    })

    expect(seen).toEqual([
      { id: 'listPets', variant: 'default', suspense: false },
      { id: 'listPets', variant: 'error', suspense: false, status: 400 },
      { id: 'getPet', variant: 'default', suspense: false },
      { id: 'getPet', variant: 'error', suspense: false, status: 500 },
      { id: 'getPet', variant: 'empty', suspense: false },
    ])
  })

  it('gives the output of a variant the same mode default as the plugin output', async () => {
    const modes: Array<string> = []
    const template = defineTemplate({
      kind: 'Operation',
      render(_node, ctx) {
        const { output } = ctx.options as { output: { path: string; mode?: string } }
        modes.push(`${ctx.variant}:${output.path}:${output.mode}`)
        return null
      },
    })
    const variants = [{ type: 'operationId', pattern: 'getPet', variants: { mock: { options: { output: { path: 'mocks' } } } } }]
    await build({ operations: [operation('getPet')] }, variantsPlugin({ variants }, [template]))

    expect(modes).toEqual(['default:.:directory', 'mock:mocks:directory'])
  })

  it('renders schema variants, and an Operations template once', async () => {
    const seen: Array<string> = []
    const schemaTemplate = defineTemplate({
      kind: 'Schema',
      variants: { input: ({ node }) => node.name === 'Pet' },
      render(node, ctx) {
        seen.push(`${node.name}:${ctx.variant}`)
        return null
      },
    })
    const operationsTemplate = defineTemplate({
      kind: 'Operations',
      render(node, ctx) {
        seen.push(`operations(${node.operations.length}):${ctx.variant}`)
        return null
      },
    })
    const schemas = [ast.factory.createSchema({ type: 'object', name: 'Pet' }), ast.factory.createSchema({ type: 'object', name: 'Owner' })]
    await build({ schemas, operations }, variantsPlugin({ exclude: [{ type: 'variant', pattern: 'default' }] }, [schemaTemplate, operationsTemplate]))

    expect(seen).toEqual(['Pet:input', 'operations(2):default'])
  })

  it('builds one printer per variant options', async () => {
    const printed: Array<string> = []
    const template = defineTemplate({
      kind: 'Operation',
      render(node, ctx) {
        printed.push(`${node.operationId}:${ctx.variant}:${ctx.printer}`)
        return null
      },
    })
    let built = 0
    await build(
      { operations },
      variantsPlugin({ variants: [{ type: 'operationId', pattern: 'Pet', variants: { error: { options: { status: 500 } } } }] }, [template], () =>
        setPrinter((ctx) => `printer${++built}(${(ctx.options as Options).status ?? 'none'})`),
      ),
    )

    expect(printed).toEqual(['listPets:default:printer1(none)', 'listPets:error:printer2(500)', 'getPet:default:printer1(none)', 'getPet:error:printer2(500)'])
  })

  it.each([
    { title: 'warns for a variant that writes the same file and names as default', options: { status: 500 }, warned: true },
    { title: 'does not warn for a variant that moves its output', options: { output: { path: 'errors' } }, warned: false },
  ])('$title', async ({ options, warned }) => {
    const template = defineTemplate({
      kind: 'Operation',
      render(node, ctx) {
        const { path } = (ctx.options as { output: { path: string } }).output
        return ast.factory.createFile({
          baseName: `${node.operationId}.ts`,
          path: `${path}/${node.operationId}.ts`,
          sources: [ast.factory.createSource({ name: node.operationId, nodes: [ast.factory.createText('export {}')] })],
        })
      },
    })
    const { diagnostics } = await build(
      { operations },
      variantsPlugin({ variants: [{ type: 'operationId', pattern: 'Pet', variants: { error: { options } } }] }, [template]),
    )
    const warnings = diagnostics.map((diagnostic) => diagnostic.message).filter((message) => message.startsWith('Variant'))

    expect(warnings).toEqual(warned ? ['Variant "error" of "variants-plugin" writes the same files and names as "default", so its output is dropped.'] : [])
  })
})
