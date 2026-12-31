import { defined } from '@internals/utils'
import { ast, enumPrimitive } from '@kubb/kit'
import type { DiscriminatorValue } from './property.ts'

/**
 * Creates a single-property object schema used as a discriminator literal.
 *
 * @example
 * ```ts
 * createDiscriminantNode({ propertyName: 'type', values: ['dog'] })
 * // -> { type: 'object', properties: [{ name: 'type', required: true, schema: enum('dog') }] }
 * ```
 */
export function createDiscriminantNode({
  propertyName,
  values,
  memberOf,
}: {
  propertyName: string
  values: Array<DiscriminatorValue>
  memberOf?: ast.RefSchemaNode | undefined
}): ast.SchemaNode {
  return ast.factory.createSchema({
    type: 'object',
    primitive: 'object',
    properties: [
      ast.factory.createProperty({
        name: propertyName,
        schema: ast.factory.createSchema({
          type: 'enum',
          primitive: enumPrimitive(values),
          enumValues: values,
          memberOf,
        }),
        required: true,
      }),
    ],
  })
}

// Every slice that pins values narrows the set, so only values they all allow count. Unpinned slices are ignored.
function intersect(slices: Array<Array<DiscriminatorValue | null>>): Array<DiscriminatorValue | null> {
  const pinned = slices.filter((values) => values.length > 0)
  return pinned.reduce((acc, values) => acc.filter((value) => values.includes(value)), pinned[0] ?? [])
}

/**
 * Returns the values a parsed union member allows for the discriminator property. A nested
 * `oneOf`/`anyOf` allows the values of any of its alternatives.
 */
export function memberValues(node: ast.SchemaNode, propertyName: string, seen = new Set<ast.SchemaNode>()): Array<DiscriminatorValue | null> {
  if (seen.has(node)) return []
  seen.add(node)
  const target = ast.ref.getTarget(node) ?? node
  if (target.type === 'union') {
    // Each alternative gets its own copy, so a schema that two of them share still counts for both.
    const values = (target.members ?? []).filter((member) => member.type !== 'null').map((member) => memberValues(member, propertyName, new Set(seen)))
    // An alternative that pins nothing allows any value, so the union pins nothing either.
    return values.some((alternative) => alternative.length === 0) ? [] : [...new Set(values.flat())]
  }

  return intersect(ast.schema.findProperties({ node, propertyName }).map((property) => [...ast.schema.getLiterals(property.schema)]))
}

// The enum `$ref` a property is typed with, also through a nullable `anyOf` or an `allOf` wrapper.
function toEnumRef(node: ast.SchemaNode): ast.RefSchemaNode | undefined {
  if (node.type === 'ref') return node.ref && ast.ref.getTarget(node)?.type === 'enum' ? node : undefined
  if (node.type === 'intersection') return node.members?.map(toEnumRef).find(Boolean)
  const nonNull = node.type === 'union' ? node.members?.filter((member) => member.type !== 'null') : undefined

  return nonNull?.length === 1 ? toEnumRef(defined(nonNull[0])) : undefined
}

/**
 * Returns the enum `$ref` typing `propertyName` in `nodes` when it holds every one of `values`, the
 * `memberOf` link of a discriminant literal.
 */
export function findEnumMemberOf({
  nodes,
  propertyName,
  values,
}: {
  nodes: Array<ast.SchemaNode>
  propertyName: string
  values: Array<DiscriminatorValue>
}): ast.RefSchemaNode | undefined {
  return nodes
    .flatMap((node) => ast.schema.findProperties({ node, propertyName }))
    .map((property) => toEnumRef(property.schema))
    .find((ref): ref is ast.RefSchemaNode => {
      const target = ast.ref.getTarget(ref)
      const literals = target ? ast.schema.getLiterals(target) : []
      return values.every((value) => literals.includes(value))
    })
}
