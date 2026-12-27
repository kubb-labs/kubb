import path from 'node:path'
import { type ast, assertValidInput } from '@kubb/kit'
import { describe, expect, it } from 'vitest'
import { printInput } from './__tests__/printInput.ts'
import { adapterOas } from './adapter.ts'
import type { AdapterOasOptions } from './types.ts'

const mocksPath = path.resolve(import.meta.dirname, '../mocks')

async function parseFixture({ name, options }: { name: string; options?: AdapterOasOptions }): Promise<ast.InputNode> {
  const { node } = await adapterOas(options).parse({ type: 'path', path: path.join(mocksPath, `${name}.yaml`) })

  return node
}

describe('adapterOas', () => {
  it.each(['petStore', 'schemaShapes', 'withExternalFileRef', 'withDeepExternalRef', 'withFragmentRef', 'phantom/main'])(
    'keeps the tree of %s',
    async (name) => {
      const input = await parseFixture({ name })

      expect(() => assertValidInput(input)).not.toThrow()
      await expect(printInput({ input })).toMatchFileSnapshot(`__snapshots__/${name.replace('/', '-')}.yaml`)
    },
  )

  it.each<[string, AdapterOasOptions]>([
    ['contentType', { contentType: 'application/xml' }],
    ['dateTypeByFormat', { dateType: { dateTime: 'stringLocal', date: 'date' } }],
    ['dateTypeOff', { dateType: false }],
    ['dateTypeOffset', { dateType: 'stringOffset' }],
    ['discriminatorPropagate', { discriminator: 'propagate' }],
    ['enumSuffix', { enumSuffix: 'values' }],
    ['enumsRoot', { enums: 'root' }],
    ['pathParamsCasing', { pathParamsCasing: 'camelcase' }],
    ['typesAsObjects', { dateType: 'date', integerType: 'number', unknownType: 'any', emptySchemaType: 'void' }],
  ])('keeps what %s changes in the tree', async (title, options) => {
    const [defaults, input] = await Promise.all([parseFixture({ name: 'schemaShapes' }), parseFixture({ name: 'schemaShapes', options })])
    const unchanged = new Set([...defaults.schemas, ...defaults.operations].map((node) => JSON.stringify(node)))
    const names = new Set(input.schemas.map((node) => node.name))
    const removed = defaults.schemas.flatMap((node) => (node.name && !names.has(node.name) ? [node.name] : []))
    const printed = printInput({ input, removed, isShown: (node) => !unchanged.has(JSON.stringify(node)) })

    expect(() => assertValidInput(input)).not.toThrow()
    await expect(printed).toMatchFileSnapshot(`__snapshots__/schemaShapes-${title}.yaml`)
  })
})
