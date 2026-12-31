import { ast } from '@kubb/kit'
import type { ParseFn } from '../context/convert-context.ts'
import type { Refs } from '../context/refs.ts'
import type { SchemaObject } from '../schema/schema-object.ts'

/**
 * Whether every value of `node` has `propertyName`: an object that requires it, any part of an
 * intersection that does, or every alternative of a union, such as a single-member `oneOf` of a base.
 */
function requiresProperty(node: ast.SchemaNode, propertyName: string, visiting = new Set<ast.SchemaNode>()): boolean {
  if (visiting.has(node)) return false
  const next = new Set(visiting).add(node)
  const requires = (member: ast.SchemaNode) => requiresProperty(member, propertyName, next)

  switch (node.type) {
    case ast.schema.types.ref: {
      const target = ast.ref.getTarget(node)
      return !!target && requires(target)
    }
    case ast.schema.types.object:
      return node.properties.some((property) => property.name === propertyName && property.required)
    case ast.schema.types.intersection:
      return (node.members ?? []).some(requires)
    case ast.schema.types.union: {
      const alternatives = (node.members ?? []).filter((member) => member.type !== ast.schema.types.null)
      return alternatives.length > 0 && alternatives.every(requires)
    }
    default:
      return false
  }
}

export type RequireDiscriminatorOptions = {
  node: ast.SchemaNode
  propertyName: string
  parse: ParseFn
  refs: Refs
}

/** Refs whose definition is being parsed again, so a union that includes its own member stops there. */
const reparsing = new Set<string>()

function reparse({
  ref,
  name,
  parse,
  refs,
}: { ref: string; name: string | undefined } & Pick<RequireDiscriminatorOptions, 'parse' | 'refs'>): ast.SchemaNode | undefined {
  const target = refs.resolve<SchemaObject>(ref, { report: false })
  if (!target) return undefined
  reparsing.add(ref)
  try {
    return parse({ schema: target, name })
  } finally {
    reparsing.delete(ref)
  }
}

/**
 * Keeps the discriminator of a pinned member required. When the member declares it optional, the
 * member is intersected with the same property schema marked required, which never collapses to `never`.
 *
 * A `$ref` member is parsed again under its emitted name, so the copy carries the name of the member's
 * own enum, such as `SedanTypeEnum`, and prints as that enum.
 */
export function requireDiscriminator({ node, propertyName, parse, refs }: RequireDiscriminatorOptions): ast.SchemaNode {
  if (requiresProperty(node, propertyName)) return node
  if (!ast.schema.findProperties({ node, propertyName }).some((property) => ast.schema.getLiterals(property.schema).length > 0)) return node

  const refNode = ast.schema.narrow(node, 'ref')
  const ref = refNode?.ref?.startsWith(refs.schemaPrefix) ? refNode.ref : undefined
  if (ref && reparsing.has(ref)) return node
  const definition = ref ? reparse({ ref, name: ast.ref.getName(refNode), parse, refs }) : node
  if (!definition) return node
  const pinned = ast.schema.findProperties({ node: definition, propertyName }).find((property) => ast.schema.getLiterals(property.schema).length > 0)
  if (!pinned) return node

  return ast.factory.createSchema({
    type: 'intersection',
    members: [
      node,
      ast.factory.createSchema({
        type: 'object',
        primitive: 'object',
        properties: [ast.factory.createProperty({ name: propertyName, schema: pinned.schema, required: true })],
      }),
    ],
  })
}
