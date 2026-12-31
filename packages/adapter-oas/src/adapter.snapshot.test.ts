import { hash } from 'node:crypto'
import path from 'node:path'
import { isRecord } from '@internals/utils'
import { ast } from '@kubb/kit'
import { COLLECTION_STYLE, dump, visit } from 'js-yaml'
import { describe, expect, it } from 'vitest'
import { adapterOas } from './adapter.ts'
import type { AdapterOasOptions } from './adapter-options.ts'
import { snapshotTree } from './testing/snapshot-tree.ts'
import { createTreeChecker } from './testing/tree-checker.ts'

type Fields = Record<string, unknown>

const mocksPath = path.resolve(import.meta.dirname, '../mocks')

async function parseFixture({ name, options }: { name: string; options?: AdapterOasOptions }): Promise<ast.InputNode> {
  const { node } = await adapterOas(options).parse({ type: 'path', path: path.join(mocksPath, `${name}.yaml`) })
  expect(createTreeChecker(node).check()).toStrictEqual([])

  return node
}

// Sorts the keys, and writes the target of a ref as `schema`, since `JSON.stringify` skips it.
function toHashable(_key: string, value: unknown): unknown {
  if (!isRecord(value)) return value
  const target = ast.ref.getTarget(value as ast.SchemaNode)
  return Object.fromEntries(Object.entries(target ? { ...value, schema: target } : value).toSorted(([a], [b]) => (a < b ? -1 : 1)))
}

// Covers what `snapshotTree` leaves out, such as the pointer of a schema and the schema a ref points at.
function hashTree(input: ast.InputNode): string {
  return hash('sha256', JSON.stringify(input, toHashable))
}

function pickChanges({ before, after }: { before: Fields; after: Fields }): Fields {
  const changed = Object.entries(after).filter(([name, value]) => JSON.stringify(value) !== JSON.stringify(before[name]))
  const removed = Object.keys(before).filter((name) => !(name in after))

  return Object.fromEntries([...changed, ...removed.map((name) => [name, 'removed'])])
}

// Writes a list of plain values, such as the values of an enum, on one line.
function toYaml(value: Fields): string {
  return dump(value, {
    lineWidth: -1,
    noRefs: true,
    transform: (documents) =>
      visit(documents, (node) => {
        if (node.kind === 'sequence' && node.items.every((item) => item.kind === 'scalar')) node.style = COLLECTION_STYLE.FLOW
      }),
  })
}

const fixtures: Record<string, Record<string, AdapterOasOptions>> = {
  'phantom/main': {},
  openapi: {
    dateTypeByFormat: { dateType: { dateTime: 'stringLocal', date: 'date' } },
    dateTypeOff: { dateType: false },
    dateTypeOffset: { dateType: 'stringOffset' },
    discriminatorPropagate: { discriminator: 'propagate' },
    enumsRoot: { enums: 'root', enumSuffix: 'values' },
    types: { dateType: 'date', integerType: 'number', unknownType: 'any', emptySchemaType: 'void' },
    xmlAndCamelCase: { contentType: 'application/xml', pathParamsCasing: 'camelcase' },
  },
  openapi30: {},
  openapi32: {},
}

describe('adapterOas', () => {
  it.each(Object.keys(fixtures))('keeps the tree of %s', async (name) => {
    const input = await parseFixture({ name })

    await expect(toYaml({ tree: hashTree(input), ...snapshotTree(input) })).toMatchFileSnapshot(`__snapshots__/${name.replace('/', '-')}.yaml`)
  })

  it.each(Object.entries(fixtures).flatMap(([name, optionSets]) => Object.entries(optionSets).map(([title, options]) => ({ name, title, options }))))(
    'keeps what $title changes in the tree of $name',
    async ({ name, title, options }) => {
      const [defaults, input] = await Promise.all([parseFixture({ name }), parseFixture({ name, options })])
      const before = snapshotTree(defaults)
      const after = snapshotTree(input)
      const changes = {
        tree: hashTree(input),
        schemas: pickChanges({ before: before.schemas, after: after.schemas }),
        operations: pickChanges({ before: before.operations, after: after.operations }),
      }

      await expect(toYaml(changes)).toMatchFileSnapshot(`__snapshots__/${name}-${title}.yaml`)
    },
  )
})
