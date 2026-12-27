import { hash } from 'node:crypto'
import path from 'node:path'
import { isRecord } from '@internals/utils'
import { type ast, assertValidInput, summarizeInput } from '@kubb/kit'
import { DEFAULT_SCALAR_STYLE_RULES, dump, SCALAR_STYLE, type ScalarLayout } from 'js-yaml'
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

// YAML allows a plain `tag?` inside braces, but some parsers, such as PyYAML, reject it.
function quoteQuestionMark(layout: ScalarLayout): void {
  if (layout.style === SCALAR_STYLE.PLAIN && layout.node.value.includes('?')) layout.style = SCALAR_STYLE.SINGLE_QUOTED
}

const scalarStyleRules = [...Object.values(DEFAULT_SCALAR_STYLE_RULES), quoteQuestionMark]

// Inside a list, a text with line breaks is quoted too.
function toFlow(value: unknown): string {
  return dump([value], { flowLevel: 0, lineWidth: -1, noRefs: true, scalarStyleRules }).trimEnd().slice(1, -1)
}

// A node goes on one line when it fits, so a snapshot stays short.
function toLines(value: object): Array<string> {
  const isList = Array.isArray(value)

  return Object.entries(value).flatMap(([key, child]) => {
    const prefix = isList ? '-' : `${toFlow(key)}:`
    const line = `${prefix} ${toFlow(child)}`
    if (typeof child !== 'object' || child === null || line.length <= 140) return [line]
    const lines = toLines(child).map((nested) => `  ${nested}`)

    return isList ? [`- ${lines[0]?.trimStart()}`, ...lines.slice(1)] : [prefix, ...lines]
  })
}

function toYaml(value: Fields): string {
  return `${toLines(value).join('\n')}\n`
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
