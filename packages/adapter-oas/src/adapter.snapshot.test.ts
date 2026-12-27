import { hash } from 'node:crypto'
import path from 'node:path'
import { isRecord } from '@internals/utils'
import { type ast, assertValidInput, summarizeInput } from '@kubb/kit'
import { COLLECTION_STYLE, dump, visit } from 'js-yaml'
import { describe, expect, it } from 'vitest'
import { adapterOas } from './adapter.ts'
import type { AdapterOasOptions } from './types.ts'

type Fields = Record<string, unknown>

const mocksPath = path.resolve(import.meta.dirname, '../mocks')

async function parseFixture({ name, options }: { name: string; options?: AdapterOasOptions }): Promise<ast.InputNode> {
  const { node } = await adapterOas(options).parse({ type: 'path', path: path.join(mocksPath, `${name}.yaml`) })
  assertValidInput(node)

  return node
}

function sortKeys(_key: string, value: unknown): unknown {
  return isRecord(value) ? Object.fromEntries(Object.entries(value).toSorted(([a], [b]) => (a < b ? -1 : 1))) : value
}

// Covers what a summary leaves out, such as the pointer of a schema and the schema a ref embeds.
function hashTree(input: ast.InputNode): string {
  return hash('sha256', JSON.stringify(input, sortKeys))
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
  withDeepExternalRef: {},
  withExternalFileRef: {},
  withFragmentRef: {},
  schemaKeywords: {
    dateTypeByFormat: { dateType: { dateTime: 'stringLocal', date: 'date' } },
    dateTypeOff: { dateType: false },
    dateTypeOffset: { dateType: 'stringOffset' },
    typesAsObjects: { dateType: 'date', integerType: 'number', unknownType: 'any', emptySchemaType: 'void' },
  },
  openapi30: {
    discriminatorPropagate: { discriminator: 'propagate' },
    enumsRoot: { enums: 'root', enumSuffix: 'values' },
    xmlAndCamelCase: { contentType: 'application/xml', pathParamsCasing: 'camelcase' },
  },
  openapi31: {
    discriminatorPropagate: { discriminator: 'propagate' },
    enumsRoot: { enums: 'root' },
    typesAsVoid: { emptySchemaType: 'void', unknownType: 'void' },
  },
  openapi32: {},
}

describe('adapterOas', () => {
  it.each(Object.keys(fixtures))('keeps the tree of %s', async (name) => {
    const input = await parseFixture({ name })

    await expect(toYaml({ tree: hashTree(input), ...summarizeInput(input) })).toMatchFileSnapshot(`__snapshots__/${name.replace('/', '-')}.yaml`)
  })

  it.each(Object.entries(fixtures).flatMap(([name, optionSets]) => Object.entries(optionSets).map(([title, options]) => ({ name, title, options }))))(
    'keeps what $title changes in the tree of $name',
    async ({ name, title, options }) => {
      const [defaults, input] = await Promise.all([parseFixture({ name }), parseFixture({ name, options })])
      const before = summarizeInput(defaults)
      const after = summarizeInput(input)
      const changes = {
        tree: hashTree(input),
        schemas: pickChanges({ before: before.schemas, after: after.schemas }),
        operations: pickChanges({ before: before.operations, after: after.operations }),
      }

      await expect(toYaml(changes)).toMatchFileSnapshot(`__snapshots__/${name}-${title}.yaml`)
    },
  )
})
