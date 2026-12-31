import { ast } from '@kubb/ast'
import { File, Raw } from '@kubb/renderer-jsx'
import { jsx } from '@kubb/renderer-jsx/jsx-runtime'
import { createResolver } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { defineExtension } from './extension/define-extension.ts'
import { defineTemplate } from './extension/define-template.ts'
import { code } from './printer/code.ts'
import { renderTemplate } from './testing.ts'

const pet = ast.factory.createSchema({ type: 'string', name: 'Pet' })
const store = ast.factory.createSchema({ type: 'string', name: 'Store' })
const getPet = ast.factory.createOperation({ operationId: 'getPet', method: 'GET', path: '/pets', tags: ['pet'] })
const getStore = ast.factory.createOperation({ operationId: 'getStore', method: 'GET', path: '/stores', tags: ['store'] })

const source = (text: string) => ast.factory.createSource({ nodes: [ast.factory.createText(text)] })

const schemaTemplate = defineTemplate({
  kind: 'Schema',
  render: (node, ctx) => ast.factory.createFile({ ...ctx.file(node), sources: [source(`// ${ctx.resolver.name(node.name!)}: ${node.description ?? ''}`)] }),
})

const operationTemplate = defineTemplate({
  kind: 'Operation',
  render: (node, ctx) => ast.factory.createFile({ ...ctx.file(node), sources: [source(`// ${node.path}`)] }),
})

describe('renderTemplate', () => {
  it('returns the printed text of each schema, without a banner', async () => {
    const { files } = await renderTemplate(schemaTemplate, { schemas: [pet, store] })

    expect(files.map((file) => file.text?.trim())).toStrictEqual(['// pet:', '// store:'])
  })

  it('renders JSX', async () => {
    const template = defineTemplate({
      kind: 'Schema',
      render: (node, ctx) => jsx(File, { ...ctx.file(node), children: jsx(Raw, { children: `// ${node.name}` }) }),
    })

    const { files } = await renderTemplate(template, { schemas: [pet] })

    expect(files[0]?.text).toContain('// Pet')
  })

  it('passes the resolver, the macros and the options to the template', async () => {
    const resolver = createResolver({ pluginName: 'plugin-test', name: (name) => `Api${name}` })

    const { files } = await renderTemplate(schemaTemplate, {
      schemas: [pet, store],
      options: { exclude: [{ type: 'schemaName', pattern: 'Store' }] },
      resolver,
      macros: [{ name: 'describe', schema: (node) => ({ ...node, description: 'from a macro' }) }],
    })

    expect(files.map((file) => file.text?.trim())).toStrictEqual(['// ApiPet: from a macro'])
  })

  it('renders each operation', async () => {
    const { files } = await renderTemplate(operationTemplate, { operations: [getPet, getStore] })

    expect(files.map((file) => file.text?.trim())).toStrictEqual(['// /pets', '// /stores'])
  })

  it('renders an Operations template once, also without operations', async () => {
    const template = defineTemplate({
      kind: 'Operations',
      render: ({ operations }, ctx) =>
        ast.factory.createFile({
          baseName: 'index.ts',
          path: `${ctx.root}/index.ts`,
          sources: [source(`// ${ctx.meta.title}: ${operations.length}`)],
        }),
    })

    const full = await renderTemplate(template, { operations: [getPet, getStore], meta: { title: 'Pets' } })
    const empty = await renderTemplate(template, { meta: { title: 'Pets' } })

    expect([...full.files, ...empty.files].map((file) => file.text?.trim())).toStrictEqual(['// Pets: 2', '// Pets: 0'])
  })

  it('lets the template read another plugin', async () => {
    const pluginTypes = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-types' },
      setup: () => ({ resolver: createResolver({ pluginName: 'plugin-types', name: (name) => `${name}Type` }), templates: [schemaTemplate] }),
    })
    const template = defineTemplate({
      kind: 'Schema',
      render: (node, ctx) =>
        ast.factory.createFile({
          ...ctx.file(node, { name: 'reader' }),
          sources: [source(code`// ${ctx.from('plugin-types').resolver.name(node.name!)}`.text)],
        }),
    })

    const { files } = await renderTemplate(template, { schemas: [pet], plugins: [pluginTypes()] })

    expect(files.find((file) => file.baseName === 'reader.ts')?.text).toContain('// PetType')
  })

  it('throws when the template reports an error', async () => {
    const template = defineTemplate({
      kind: 'Schema',
      render(node, ctx) {
        ctx.error(`No support for ${node.name}`)
        return null
      },
    })

    await expect(renderTemplate(template, { schemas: [pet] })).rejects.toThrow('No support for Pet')
  })

  it('returns the warnings of the template', async () => {
    const template = defineTemplate({
      kind: 'Schema',
      render(node, ctx) {
        ctx.warn(`${node.name} has no example`)
        return null
      },
    })

    const { diagnostics } = await renderTemplate(template, { schemas: [pet] })

    expect(diagnostics).toContainEqual(expect.objectContaining({ severity: 'warning', message: 'Pet has no example' }))
  })
})
