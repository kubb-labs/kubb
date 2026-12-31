import { ast, macroDiscriminatorEnum } from '@kubb/kit'
import { isReference } from '../schema/schema-checks.ts'
import { createDiscriminantNode, findEnumMemberOf, memberValues } from './discriminant.ts'
import { findDiscriminators, getDefaultMappingRef } from './mapping.ts'
import { type DiscriminatorValue, lookUp, pinsProperty, propertyTypeOf, typedKeys } from './property.ts'
import { requireDiscriminator } from './require-discriminator.ts'
import type { ParseFn } from '../schema/convert-context.ts'
import type { Refs } from '../schema/refs.ts'
import type { DiscriminatorMode, DiscriminatorObject } from '../schema/schema-object.ts'
import { isSchema, toSubschema } from '../schema/subschemas.ts'

export type NarrowOptions = {
  discriminator: DiscriminatorObject
  discriminatorMode: DiscriminatorMode
  sharedPropertiesNode: ast.SchemaNode | undefined
  parentType?: unknown
  parse: ParseFn
  name: string | null | undefined
  refs: Refs
}

/**
 * Whether a member can carry the discriminator property. A discriminator is only a hint, so an array
 * or primitive member keeps its own type instead of an intersection no value can satisfy.
 */
function isObjectLike(member: unknown, refs: Refs): boolean {
  const type = lookUp(member, refs)?.type
  if (type === undefined) return true

  return Array.isArray(type) ? type.includes('object') : type === 'object'
}

/**
 * Returns the discriminator values that select `member`: its keys in `mapping`, or its schema name when there is no
 * `mapping`. The default member accepts every value outside `mapping`, so it has none.
 */
function getDiscriminatorKeys({ member, discriminator, refs }: { member: unknown } & Pick<NarrowOptions, 'discriminator' | 'refs'>): Array<string> {
  if (!isReference(member) || member.$ref === getDefaultMappingRef({ discriminator, refs })) return []
  if (discriminator.mapping) return findDiscriminators({ mapping: discriminator.mapping, ref: member.$ref, refs })
  const name = ast.ref.getName(member.$ref)
  if (!name || !refs.resolve(member.$ref, { report: false })) return []

  // Two different literals on one property collapse it to `never`, so a member that pins its own value keeps it.
  return pinsProperty({ schema: member, propertyName: discriminator.propertyName, refs, seen: new Set() }) ? [] : [name]
}

/** Whether the member allows only values that `mapping` gives it. */
function isPinnedTo({ node, propertyName, values }: { node: ast.SchemaNode; propertyName: string; values: Array<DiscriminatorValue> }): boolean {
  const pinned = memberValues(node, propertyName).filter((value) => value !== null)

  return pinned.length > 0 && pinned.every((value) => values.includes(value))
}

/** Creates the object that pins the discriminator, from the property the union declares when there is one. */
function createMemberDiscriminant({
  sharedPropertiesNode,
  propertyName,
  values,
  memberOf,
}: {
  sharedPropertiesNode: ast.SchemaNode | undefined
  propertyName: string
  values: Array<DiscriminatorValue>
  memberOf: ast.RefSchemaNode | undefined
}): ast.SchemaNode {
  const narrowed =
    sharedPropertiesNode && ast.macro.apply(sharedPropertiesNode, [macroDiscriminatorEnum({ propertyName, values, memberOf })], { depth: 'shallow' })
  const property = ast.schema.narrow(narrowed, 'object')?.properties.find((entry) => entry.name === propertyName)
  if (!property) return createDiscriminantNode({ propertyName, values, memberOf })

  return ast.factory.createSchema({ type: 'object', primitive: 'object', properties: [property] })
}

/** Parses one union member, and intersects it with its discriminant when the discriminator selects it by value. */
function narrowMember({
  member,
  discriminator,
  discriminatorMode,
  sharedPropertiesNode,
  parentType,
  parse,
  name,
  refs,
}: NarrowOptions & { member: unknown }): ast.SchemaNode {
  const { propertyName, mapping } = discriminator
  const node = parse({ schema: toSubschema(member), name })
  const keys = getDiscriminatorKeys({ member, discriminator, refs })
  if (!keys.length || !isObjectLike(member, refs)) return node

  const values = typedKeys({ keys, propertyType: propertyTypeOf({ schema: isSchema(member) ? member : undefined, propertyName, refs }) ?? parentType })
  const isPreserve = discriminatorMode === 'preserve'
  if (isPreserve && mapping && isPinnedTo({ node, propertyName, values })) return requireDiscriminator({ node, propertyName, parse, refs })
  const memberOf = isPreserve ? findEnumMemberOf({ nodes: [node], propertyName, values }) : undefined

  return ast.factory.createSchema({
    type: 'intersection',
    members: [node, createMemberDiscriminant({ sharedPropertiesNode, propertyName, values, memberOf })],
  })
}

/**
 * Narrows each `oneOf`/`anyOf` member with its discriminant value, intersecting the member's own
 * node with either the shared-properties slice carrying that value, or a synthetic discriminant
 * literal. The referenced child schema's own definition is left untouched — narrowing happens only
 * at this union usage site, which is what makes this mode "preserve" (as opposed to `propagate`,
 * which additionally patches the child schema's own definition in a post-pass).
 * In `preserve` mode, a member that already pins the discriminator to its mapped values is returned
 * unchanged, since a named TypeScript enum intersected with the same literal is `never`.
 */
export function narrowUnionMembers({ unionMembers, ...options }: NarrowOptions & { unionMembers: Array<unknown> }): Array<ast.SchemaNode> {
  return unionMembers.map((member) => narrowMember({ member, ...options }))
}
