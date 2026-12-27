import { isRecord } from '@internals/utils'
import { ast } from '@kubb/ast'
import { childName } from './utils/names.ts'
import { literalFields, nodeKinds } from './utils/nodes.ts'

type Fields = Record<string, unknown>

/**
 * What `summarizeInput` returns. `schemas` is keyed by name and `operations` by `operationId`.
 */
export type InputSummary = {
  meta: unknown
  schemas: Record<string, unknown>
  operations: Record<string, unknown>
}

// An empty `auth` is not one of these, since it means that an operation needs no credentials.
const emptyFields = new Set(['content', 'keysToOmit', 'parameters', 'tags'])

function assertUnique({ names, label }: { names: Array<string>; label: string }): void {
  if (new Set(names).size !== names.length) throw new Error(`${label} has two entries with one name.`)
}

function toRecord({ entries, label }: { entries: Array<[string, unknown]>; label: string }): Fields {
  assertUnique({ names: entries.map(([name]) => name), label })

  return Object.fromEntries(entries)
}

function mapFields({ fields, summarize }: { fields: Fields; summarize: (field: [string, unknown]) => unknown }): Fields {
  const shown = Object.entries(fields).filter(([, value]) => value !== undefined)

  return Object.fromEntries(shown.toSorted(([a], [b]) => (a < b ? -1 : 1)).map((field) => [field[0], summarize(field)]))
}

function summarizeLiteral(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(summarizeLiteral)
  if (!isRecord(value) || value instanceof Date) return value

  return mapFields({ fields: value, summarize: ([, child]) => summarizeLiteral(child) })
}

function summarizeFields({ kind: _kind, pointer: _pointer, ...fields }: Fields): Fields {
  return mapFields({ fields, summarize: ([key, value]) => (literalFields.has(key) ? summarizeLiteral(value) : summarizeValue(value)) })
}

function summarizeNode(node: Fields): Fields {
  const isEmpty = (value: unknown) => value === null || (Array.isArray(value) && value.length === 0)
  const shown = Object.entries(node).filter(([key, value]) => !(emptyFields.has(key) && isEmpty(value)))

  return summarizeFields(Object.fromEntries(shown))
}

function summarizeValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(summarizeValue)
  if (!isRecord(value) || value instanceof Date) return value
  if (value.kind === ast.node.kinds.schema) return summarizeSchema({ node: value as ast.SchemaNode })

  return nodeKinds.has(value.kind) ? summarizeNode(value) : mapFields({ fields: value, summarize: ([, child]) => summarizeValue(child) })
}

// Escapes a `?` in a name, since an unescaped one marks an optional property.
function toPropertyKey({ name, required }: ast.PropertyNode): string {
  return `${name.replace(/[\\?]/g, '\\$&')}${required ? '' : '?'}`
}

function summarizeProperty({ property, owner }: { property: ast.PropertyNode; owner: ast.SchemaNode }): [string, unknown] {
  const { name, required, schema, ...rest } = property
  const { optional, nullish } = ast.schema.applyOptionality(schema, required)
  const summary = summarizeSchema({ node: schema, derived: { name: childName(owner.name, name), optional, nullish } })
  const fields = summarizeFields(rest)

  return [toPropertyKey(property), Object.keys(fields).length > 0 ? { ...fields, schema: summary } : summary]
}

function summarizeOwnFields({ node, derived }: { node: ast.SchemaNode; derived: Fields }): Fields {
  const target = ast.ref.getName(node)
  const { type: _type, name, ref, schema: _embedded, properties: _properties, ...own }: Fields = node
  const { primitive } = ast.factory.createSchema({ type: node.type } as ast.SchemaNode)
  const { name: derivedName, ...values }: Fields = { primitive, ...derived }

  return summarizeFields({
    ...own,
    // A value that differs from the derived one is shown, and `null` marks one that is missing.
    ...Object.fromEntries(Object.entries(values).map(([key, value]) => [key, own[key] === value ? undefined : (own[key] ?? null)])),
    name: name === target || name === derivedName ? undefined : name,
    ref: typeof ref === 'string' && ast.ref.getName(ref) === target ? undefined : ref,
  })
}

function summarizeProperties(node: ast.SchemaNode): Fields {
  if (node.type !== 'object' || node.properties.length === 0) return {}
  // Checks the names themselves, since a required `x` and an optional `x` have different keys.
  assertUnique({ names: node.properties.map(({ name }) => name), label: `Schema \`${node.name}\`` })

  return { properties: Object.fromEntries(node.properties.map((property) => summarizeProperty({ property, owner: node }))) }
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
 * - `$Pet` is a ref to `Pet`, and `name?` is an optional property. A `?` that is part of a name is written as `\?`.
 * - A field is left out when its value follows from the type of the schema or from the property that holds it.
 * - Every `pointer`, the schema a ref embeds, and the empty `parameters`, `content`, `tags` and `keysToOmit` are left out.
 *
 * @example
 * ```ts
 * const { node } = await adapterCustom().parse({ type: 'path', path: './spec.yaml' })
 *
 * expect(summarizeInput(node)).toMatchSnapshot()
 * ```
 */
export function summarizeInput(input: ast.InputNode): InputSummary {
  return {
    meta: summarizeLiteral(input.meta),
    schemas: toRecord({ entries: input.schemas.map((node) => [node.name ?? '', summarizeSchema({ node, derived: { name: node.name } })]), label: '`schemas`' }),
    operations: toRecord({ entries: input.operations.map(({ operationId, ...node }) => [operationId, summarizeNode(node)]), label: '`operations`' }),
  }
}
