import { ast } from '@kubb/kit'

export type DiscriminatorTarget = {
  propertyName: string
  enumValues: Array<string | number | boolean>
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
    // Case 1: top-level schema is a union (oneOf/anyOf with discriminator)
    // Case 2: top-level schema is an intersection wrapping a union (oneOf/anyOf + shared properties)
    const unionNode =
      ast.schema.narrow(schema, 'union') ??
      ast.schema
        .narrow(schema, 'intersection')
        ?.members?.map((member) => ast.schema.narrow(member, 'union'))
        .find((union) => union)

    if (!unionNode?.discriminatorPropertyName || !unionNode.members) continue

    const { discriminatorPropertyName, members } = unionNode

    for (const member of members) {
      // Members with a discriminant value are intersections: [RefSchemaNode, ObjectSchemaNode]
      const intersectionNode = ast.schema.narrow(member, 'intersection')
      if (!intersectionNode?.members) continue

      let refNode: ast.SchemaNodeByType['ref'] | null = null
      let objNode: ast.SchemaNodeByType['object'] | null = null

      for (const m of intersectionNode.members) {
        refNode ??= ast.schema.narrow(m, 'ref')
        objNode ??= ast.schema.narrow(m, 'object')
      }

      if (!refNode?.name || !objNode) continue

      const prop = objNode.properties.find((p) => p.name === discriminatorPropertyName)
      const enumNode = prop ? ast.schema.narrow(prop.schema, 'enum') : null
      if (!enumNode?.enumValues?.length) continue

      const enumValues = enumNode.enumValues.filter((v): v is string | number | boolean => v !== null)
      if (!enumValues.length) continue

      // A child renamed by a name collision is emitted, and looked up, under its unique name.
      const childName = refNode.targetName ?? refNode.name
      const existing = childMap.get(childName)
      if (!existing) {
        childMap.set(childName, { propertyName: discriminatorPropertyName, enumValues: [...new Set(enumValues)] })
        continue
      }
      existing.enumValues = [...new Set([...existing.enumValues, ...enumValues])]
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
