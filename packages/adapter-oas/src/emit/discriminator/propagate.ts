import { ast } from '@kubb/kit'

export type DiscriminatorTarget = {
  propertyName: string
  enumValues: Array<string | number | boolean>
}

// Case 1: the schema is a discriminated union. Case 2: an intersection wraps one, as for a union with shared properties.
function findUnion(schema: ast.SchemaNode): ast.SchemaNodeByType['union'] | null | undefined {
  return (
    ast.schema.narrow(schema, 'union') ??
    ast.schema
      .narrow(schema, 'intersection')
      ?.members?.map((member) => ast.schema.narrow(member, 'union'))
      .find((union) => union)
  )
}

// The enum values `objNode` pins `propertyName` to, without `null`.
function pinnedValues(objNode: ast.SchemaNodeByType['object'], propertyName: string): DiscriminatorTarget['enumValues'] {
  const prop = objNode.properties.find((p) => p.name === propertyName)
  const enumNode = prop ? ast.schema.narrow(prop.schema, 'enum') : null
  return enumNode?.enumValues?.filter((v): v is string | number | boolean => v !== null) ?? []
}

// A member with a discriminant value is an intersection of its ref and an object that pins the property.
function memberDiscriminant(member: ast.SchemaNode, propertyName: string): { name: string; enumValues: DiscriminatorTarget['enumValues'] } | null {
  const members = ast.schema.narrow(member, 'intersection')?.members ?? []
  const refNode = members.map((m) => ast.schema.narrow(m, 'ref')).find(Boolean)
  const objNode = members.map((m) => ast.schema.narrow(m, 'object')).find(Boolean)
  if (!refNode?.name || !objNode) return null

  const enumValues = pinnedValues(objNode, propertyName)
  // A child renamed by a name collision is emitted, and looked up, under its unique name.
  return enumValues.length ? { name: refNode.targetName ?? refNode.name, enumValues } : null
}

/**
 * Maps each child schema's emitted name to its discriminator patch data by scanning the given
 * top-level AST schema nodes for union schemas that carry a `discriminatorPropertyName`.
 *
 * Called on a small pre-parsed subset of schemas (only the discriminator parents)
 * rather than on all schemas at once.
 */
export function buildDiscriminatorChildMap(schemas: Array<ast.SchemaNode>): Map<string, DiscriminatorTarget> {
  const childMap = new Map<string, DiscriminatorTarget>()

  for (const schema of schemas) {
    const unionNode = findUnion(schema)
    if (!unionNode?.discriminatorPropertyName || !unionNode.members) continue
    const propertyName = unionNode.discriminatorPropertyName

    for (const member of unionNode.members) {
      const child = memberDiscriminant(member, propertyName)
      if (!child) continue
      const existing = childMap.get(child.name)
      const enumValues = [...new Set([...(existing?.enumValues ?? []), ...child.enumValues])]
      if (existing) existing.enumValues = enumValues
      else childMap.set(child.name, { propertyName, enumValues })
    }
  }

  return childMap
}

/**
 * Patches a single top-level `SchemaNode` with its discriminator entry (adds or replaces
 * the discriminant property).
 *
 * A child declared with `allOf` parses to an intersection rather than an object, so the
 * discriminant is intersected on as an extra member instead.
 */
export function patchDiscriminatorNode(node: ast.SchemaNode, entry: { propertyName: string; enumValues: Array<string | number | boolean> }): ast.SchemaNode {
  const { propertyName, enumValues } = entry
  const enumSchema = ast.factory.createSchema({ type: 'enum', enumValues })
  const newProp = ast.factory.createProperty({ name: propertyName, required: true, schema: enumSchema })

  const objectNode = ast.schema.narrow(node, 'object')
  if (objectNode) {
    const existingIdx = objectNode.properties.findIndex((p) => p.name === propertyName)
    const newProperties = existingIdx >= 0 ? objectNode.properties.map((p, i) => (i === existingIdx ? newProp : p)) : [...objectNode.properties, newProp]

    return { ...objectNode, properties: newProperties }
  }

  const intersectionNode = ast.schema.narrow(node, 'intersection')
  if (!intersectionNode?.members) return node

  const discriminantNode = ast.factory.createSchema({ type: 'object', primitive: 'object', properties: [newProp] })
  const patchedIdx = intersectionNode.members.findIndex((member) => ast.schema.narrow(member, 'object')?.properties.some((p) => p.name === propertyName))

  const newMembers =
    patchedIdx >= 0
      ? intersectionNode.members.map((member, i) => (i === patchedIdx ? patchDiscriminatorNode(member, entry) : member))
      : [...intersectionNode.members, discriminantNode]

  return { ...intersectionNode, members: newMembers }
}
