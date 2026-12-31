import { ast } from '@kubb/kit'

export type DiscriminatorTarget = {
  propertyName: string
  enumValues: Array<string | number | boolean>
}

type ChildDiscriminant = { name: string; enumValues: DiscriminatorTarget['enumValues'] }

function pinnedValues({ objNode, propertyName }: { objNode: ast.SchemaNodeByType['object']; propertyName: string }): DiscriminatorTarget['enumValues'] {
  const prop = objNode.properties.find((p) => p.name === propertyName)
  const enumNode = prop ? ast.schema.narrow(prop.schema, 'enum') : undefined
  return enumNode?.enumValues?.filter((v): v is string | number | boolean => v !== null) ?? []
}

function memberDiscriminant({ member, propertyName }: { member: ast.SchemaNode; propertyName: string }): ChildDiscriminant | undefined {
  const members = ast.schema.narrow(member, 'intersection')?.members ?? []
  const refNode = members.map((m) => ast.schema.narrow(m, 'ref')).find(Boolean)
  const objNode = members.map((m) => ast.schema.narrow(m, 'object')).find(Boolean)
  if (!refNode?.name || !objNode) return undefined

  const enumValues = pinnedValues({ objNode, propertyName })
  // A child renamed by a name collision is emitted, and looked up, under its unique name.
  return enumValues.length ? { name: refNode.targetName ?? refNode.name, enumValues } : undefined
}

/**
 * Maps each child schema's emitted name to its discriminator patch data, one entry per discriminator property, by scanning the given
 * AST schema nodes, and the schemas nested in them, for union schemas that carry a `discriminatorPropertyName`.
 * A union can sit at the root, inside an intersection (a union with shared properties), on a property, or on array `items`.
 * Ref targets are not followed.
 *
 * Called on a small pre-parsed subset of schemas (only the discriminator parents)
 * rather than on all schemas at once.
 */
export function buildDiscriminatorChildMap(schemas: Array<ast.SchemaNode>): Map<string, Array<DiscriminatorTarget>> {
  const childMap = new Map<string, Array<DiscriminatorTarget>>()
  const unions = schemas.flatMap((schema) => ast.node.collect<ast.SchemaNodeByType['union']>(schema, { schema: (node) => ast.schema.narrow(node, 'union') }))

  for (const unionNode of unions) {
    if (!unionNode.discriminatorPropertyName || !unionNode.members) continue
    const propertyName = unionNode.discriminatorPropertyName

    for (const member of unionNode.members) {
      const child = memberDiscriminant({ member, propertyName })
      if (!child) continue
      // Values merge per property name, so a child of unions on different properties gets one discriminant for each.
      const targets = childMap.get(child.name) ?? []
      const existing = targets.find((target) => target.propertyName === propertyName)
      if (existing) existing.enumValues = [...new Set([...existing.enumValues, ...child.enumValues])]
      else targets.push({ propertyName, enumValues: child.enumValues })
      childMap.set(child.name, targets)
    }
  }

  return childMap
}

/**
 * Patches a single top-level `SchemaNode` with its discriminator entry (adds or replaces
 * the discriminant property).
 *
 * A child declared with `allOf` parses to an intersection rather than an object, so the
 * discriminant is intersected on as an extra member instead. A child that is only an alias,
 * such as a single-member `allOf: [$ref]`, parses to a ref, so it becomes an intersection of
 * that ref and the discriminant, and the shared target stays as it is.
 */
export function patchDiscriminatorNode(node: ast.SchemaNode, entry: { propertyName: string; enumValues: Array<string | number | boolean> }): ast.SchemaNode {
  const { propertyName, enumValues } = entry

  const refNode = ast.schema.narrow(node, 'ref')
  if (refNode?.ref) {
    const { name, pointer, title, description, deprecated, ...target } = refNode
    const intersectionNode = ast.factory.createSchema({
      type: 'intersection',
      name,
      pointer,
      title,
      description,
      deprecated,
      members: [{ ...target, name: ast.ref.getName(refNode.ref) }],
    })

    return patchDiscriminatorNode(intersectionNode, entry)
  }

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
