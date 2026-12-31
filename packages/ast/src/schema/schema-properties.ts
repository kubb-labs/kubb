import { memo } from '@internals/utils'
import type { PropertyNode } from '../nodes/property.ts'
import type { SchemaNode } from '../nodes/schema.ts'
import { getTarget } from './refs.ts'

/**
 * Finds every matching property exposed by an object, resolved reference, or intersection.
 *
 * References are followed through their parsed `schema`. Circular references terminate without
 * revisiting a node. Unions are not traversed because a property on one branch does not describe
 * every branch.
 *
 * @example Faker discriminator narrowing
 * ```ts
 * const values = resolveSchemaProperties({ node: member, propertyName: union.discriminatorPropertyName }).flatMap(({ schema }) =>
 *   getSchemaLiteralValues(schema),
 * )
 * const typeName = `Extract<Pet, { type: ${values.map(JSON.stringify).join(' | ')} }>`
 * ```
 *
 * @example Zod discriminated unions
 * ```ts
 * const canDiscriminate = union.members?.every(
 *   (member) => resolveSchemaProperties({ node: member, propertyName: 'type' }).length > 0,
 * )
 * const expression = canDiscriminate ? `z.discriminatedUnion('type', members)` : `z.union(members)`
 * ```
 *
 * @example TypeScript property lookup
 * ```ts
 * const properties = resolveSchemaProperties({ node: schema, propertyName: 'status' })
 * const statusSchemas = properties.map((property) => print(property.schema))
 * ```
 */
export function resolveSchemaProperties({ node, propertyName }: { node: SchemaNode; propertyName: string }): ReadonlyArray<PropertyNode> {
  const properties: Array<PropertyNode> = []
  walkSchema(node, 'intersection', (current) => {
    if (current.type !== 'object') return
    const property = current.properties.find((candidate) => candidate.name === propertyName)
    if (property) properties.push(property)
  })
  return properties
}

function walkSchema(node: SchemaNode, through: 'union' | 'intersection', visit: (schema: SchemaNode) => void): void {
  const visited = new WeakSet<SchemaNode>()

  function walk(current: SchemaNode | null | undefined): void {
    if (!current || visited.has(current)) return
    visited.add(current)
    visit(current)

    if (current.type === 'ref') {
      walk(getTarget(current))
      return
    }
    if (current.type === through) for (const member of current.members ?? []) walk(member)
  }

  walk(node)
}

/**
 * Reads the unique literal values represented by an enum, resolved reference, or union.
 *
 * Named enum values take precedence over simple enum values, matching how printers consume
 * `EnumSchemaNode`.
 *
 * @example
 * ```ts
 * const values = getSchemaLiteralValues(enumNode)
 * // ['cat', 'dog']
 * ```
 */
export function getSchemaLiteralValues(node: SchemaNode): ReadonlyArray<LiteralValue> {
  return memo(literalValues, node, () => {
    const values = new Set<LiteralValue>()
    walkSchema(node, 'union', (current) => {
      if (current.type !== 'enum') return
      for (const value of current.namedEnumValues?.map((item) => item.value) ?? current.enumValues ?? []) values.add(value)
    })
    return Object.freeze([...values])
  })
}

export type LiteralValue = string | number | boolean | null

// Printers read an enum's values each time they print it.
const literalValues = memo.create<SchemaNode, ReadonlyArray<LiteralValue>>({ weak: true })

// Names of every property an object, resolved reference, or intersection exposes.
function collectPropertyNames(node: SchemaNode): Set<string> {
  const names = new Set<string>()
  walkSchema(node, 'intersection', (current) => {
    if (current.type === 'object') for (const property of current.properties) names.add(property.name)
  })
  return names
}

/**
 * Infers an implicit discriminator: a property every member exposes with a distinct single
 * literal value, the same shape a declared OpenAPI `discriminator` already narrows on.
 */
export function inferDiscriminatorPropertyName(members: ReadonlyArray<SchemaNode>): string | undefined {
  if (members.length < 2) return undefined

  let candidates: Set<string> | undefined
  for (const member of members) {
    const names = collectPropertyNames(member)
    candidates = candidates ? new Set([...candidates].filter((name) => names.has(name))) : names
  }

  for (const name of candidates ?? []) {
    const values = members.map((member) => {
      const literals = new Set(resolveSchemaProperties({ node: member, propertyName: name }).flatMap((property) => getSchemaLiteralValues(property.schema)))
      return literals.size === 1 ? [...literals][0] : undefined
    })

    if (values.every((value) => value !== undefined) && new Set(values).size === members.length) {
      return name
    }
  }

  return undefined
}
