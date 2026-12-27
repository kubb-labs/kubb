import { isRecord } from '@internals/utils'
import { ast } from '@kubb/ast'
import { childName } from './utils/names.ts'
import { dataFields, isNode } from './utils/nodes.ts'

type Fields = Record<string, unknown>

/**
 * What `summarizeInputNode` returns. `schemas` is keyed by name and `operations` by `operationId`.
 */
export type InputNodeSummary = {
  meta: unknown
  schemas: Record<string, unknown>
  operations: Record<string, unknown>
}

const hiddenFields = new Set(['kind', 'pointer'])
// An empty `auth` is not one of these, since it means that an operation needs no credentials.
const hiddenWhenEmpty = new Set(['content', 'keysToOmit', 'parameters', 'tags'])

function toRecord({ entries, label }: { entries: Array<{ name: string; key?: string; value: unknown }>; label: string }): Fields {
  if (new Set(entries.map(({ name }) => name)).size !== entries.length) throw new Error(`${label} has two entries with one name.`)

  return Object.fromEntries(entries.map(({ name, key = name, value }) => [key, value]))
}

function isHidden([key, value]: [string, unknown]): boolean {
  const isEmpty = value === null || (Array.isArray(value) && value.length === 0)

  return hiddenFields.has(key) || (hiddenWhenEmpty.has(key) && isEmpty)
}

function summarizeFields({ fields, isData = false }: { fields: Fields; isData?: boolean }): Fields {
  const hasNodeFields = !isData && isNode(fields)
  const shown = Object.entries(fields).filter((field) => field[1] !== undefined && !(hasNodeFields && isHidden(field)))

  return Object.fromEntries(
    shown
      .toSorted(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, value]) => [key, summarizeValue({ value, isData: isData || (hasNodeFields && dataFields.has(key)) })]),
  )
}

function summarizeValue({ value, isData }: { value: unknown; isData: boolean }): unknown {
  if (Array.isArray(value)) return value.map((item) => summarizeValue({ value: item, isData }))
  if (!isRecord(value) || value instanceof Date) return value
  if (!isData && value.kind === ast.node.kinds.schema) return summarizeSchema({ node: value as ast.SchemaNode })

  return summarizeFields({ fields: value, isData })
}

// Escapes a `?` in a name, since an unescaped one marks an optional property.
function toPropertyKey({ name, required }: ast.PropertyNode): string {
  return `${name.replace(/[\\?]/g, '\\$&')}${required ? '' : '?'}`
}

function summarizeProperty({ property, owner }: { property: ast.PropertyNode; owner: ast.SchemaNode }): { name: string; key: string; value: unknown } {
  const { name, required, schema, ...rest } = property
  const { optional, nullish } = ast.schema.applyOptionality(schema, required)
  const summary = summarizeSchema({ node: schema, derived: { name: childName(owner.name, name), optional, nullish } })
  const fields = summarizeFields({ fields: rest })

  return { name, key: toPropertyKey(property), value: Object.keys(fields).length > 0 ? { ...fields, schema: summary } : summary }
}

function summarizeOwnFields({ node, derived }: { node: ast.SchemaNode; derived: Fields }): Fields {
  const target = ast.ref.getName(node)
  const { type: _type, name, ref, schema: _embedded, properties: _properties, ...own }: Fields = node
  const { primitive } = ast.factory.createSchema({ type: node.type } as ast.SchemaNode)
  const { name: derivedName, ...values }: Fields = { primitive, ...derived }

  const fields = {
    ...own,
    // A value that differs from the derived one is shown, and `null` marks one that is missing.
    ...Object.fromEntries(Object.entries(values).map(([key, value]) => [key, own[key] === value ? undefined : (own[key] ?? null)])),
    name: name === target || name === derivedName ? undefined : name,
    ref: typeof ref === 'string' && ast.ref.getName(ref) === target ? undefined : ref,
  }

  return summarizeFields({ fields })
}

function summarizeProperties(node: ast.SchemaNode): Fields {
  if (node.type !== 'object' || node.properties.length === 0) return {}
  const entries = node.properties.map((property) => summarizeProperty({ property, owner: node }))

  return { properties: toRecord({ entries, label: `Schema \`${node.name}\`` }) }
}

function summarizeSchema({ node, derived = {} }: { node: ast.SchemaNode; derived?: Fields }): unknown {
  const target = ast.ref.getName(node)
  const fields = { ...summarizeOwnFields({ node, derived }), ...summarizeProperties(node) }
  if (Object.keys(fields).length === 0) return target ? `$${target}` : node.type

  return { ...(target ? { ref: `$${target}` } : { type: node.type }), ...fields }
}

/**
 * Turns the tree an adapter returns into a short plain object, to compare in a snapshot test. Works for the tree of any adapter.
 *
 * - `$Pet` is a ref to `Pet`, and `name?` is an optional property. In a property name, a `?` is written as `\?` and a `\` as `\\`.
 * - A field is left out when its value follows from the type of the schema or from the property that holds it.
 * - The `kind` and `pointer` of every node, the schema a ref embeds, and the empty `parameters`, `content`, `tags` and `keysToOmit` are left out.
 * - A schema without a `name` looks the same as one with the name its property gives it.
 *
 * @example
 * ```ts
 * const { node } = await adapterCustom().parse({ type: 'path', path: './spec.yaml' })
 *
 * expect(summarizeInputNode(node)).toMatchSnapshot()
 * ```
 */
export function summarizeInputNode(input: ast.InputNode): InputNodeSummary {
  const schemas = input.schemas.map((node) => ({ name: node.name ?? '', value: summarizeSchema({ node, derived: { name: node.name } }) }))
  const operations = input.operations.map(({ operationId, ...fields }) => ({ name: operationId, value: summarizeFields({ fields }) }))

  return {
    meta: summarizeValue({ value: input.meta, isData: true }),
    schemas: toRecord({ entries: schemas, label: '`schemas`' }),
    operations: toRecord({ entries: operations, label: '`operations`' }),
  }
}
