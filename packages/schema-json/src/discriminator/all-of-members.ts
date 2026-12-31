import { isDiscriminator, isReference } from '../schema/schema-checks.ts'
import { findDiscriminators, getDefaultMappingRef, getDiscriminator, getMappingKeys } from './mapping.ts'
import { type DiscriminatorValue, propertyTypeOf, typedKeys } from './property.ts'
import type { Refs } from '../schema/refs.ts'
import type { DiscriminatorObject, ReferenceObject, SchemaObject } from '../schema/schema-object.ts'

export type Discriminant = { propertyName: string; values: Array<DiscriminatorValue> }

type ChildOptions = { parent: SchemaObject; discriminator: DiscriminatorObject; childRef: string; refs: Refs }

/**
 * Lists the mapping keys of a child of a plain discriminated object, plus the keys of the discriminators nested below that child.
 */
function getNestedKeys({ discriminator: { propertyName, mapping }, childRef, refs }: ChildOptions): Array<string> {
  const own = findDiscriminators({ mapping, ref: childRef, refs }).map((key) => [key, childRef])

  return [...new Set(getMappingKeys({ discriminator: { propertyName, mapping: Object.fromEntries(own) }, refs }))]
}

/**
 * Lists the mapping keys that a child is narrowed to.
 */
function getChildKeys({ narrowBase, ...child }: ChildOptions & { narrowBase: boolean }): Array<string> {
  const { parent, discriminator, childRef, refs } = child
  if (isDiscriminator(parent) && !parent.oneOf && !parent.anyOf) return narrowBase ? getNestedKeys(child) : []
  // The default child accepts every value outside `mapping`, so it gets no discriminant.
  if (childRef === getDefaultMappingRef({ discriminator, refs })) return []

  return findDiscriminators({ mapping: discriminator.mapping, ref: childRef, refs })
}

/**
 * Gives the mapping keys the type of the discriminator property, read from the parent, then from the child when the parent declares none.
 */
function toDiscriminant({ parent, discriminator: { propertyName }, childRef, refs, keys }: ChildOptions & { keys: Array<string> }): Discriminant {
  const propertyType = propertyTypeOf({ schema: parent, propertyName, refs }) ?? propertyTypeOf({ schema: { $ref: childRef }, propertyName, refs })

  return { propertyName, values: typedKeys({ keys, propertyType }) }
}

/**
 * Whether the discriminant of the child replaces the parent: only when the parent is a `oneOf` or `anyOf` that maps or lists the child.
 */
function isReplacedParent({ parent, discriminator, childRef, refs }: ChildOptions): boolean {
  const union = parent.oneOf ?? parent.anyOf
  if (!union) return false
  if (childRef === getDefaultMappingRef({ discriminator, refs })) return true
  if (findDiscriminators({ mapping: discriminator.mapping, ref: childRef, refs }).length) return true

  return union.some((member) => isReference(member) && member.$ref === childRef)
}

/**
 * Drops the discriminator from an inline `allOf` member when a `$ref` sibling already declares one on
 * the same property. That mapping names the schema's own children, and keeping it pins the property
 * to those keys next to the parent's, which leaves `never`.
 */
export function removeInheritedDiscriminator({
  members,
  refs,
}: {
  members: Array<SchemaObject | ReferenceObject>
  refs: Refs
}): Array<SchemaObject | ReferenceObject> {
  const inherited = new Set(
    members.flatMap((member) => {
      const parent = isReference(member) ? refs.resolve<SchemaObject>(member.$ref, { report: false }) : null
      return (parent && getDiscriminator(parent)?.propertyName) || []
    }),
  )

  return members.map((member) => {
    if (isReference(member) || !isDiscriminator(member) || member.oneOf || member.anyOf) return member
    if (!inherited.has(member.discriminator.propertyName)) return member
    const { discriminator: _discriminator, ...rest } = member

    return rest
  })
}

/**
 * Filters the discriminated members out of an `allOf` list: an `allOf` member that `$ref`s a
 * discriminated union's parent, where this schema is itself one of that union's children, is
 * dropped from `members` and its discriminant value collected instead — the same synthetic
 * literal `narrowUnionMembers` produces, so the emitted node stays a plain intersection rather
 * than nesting the whole parent union one level deeper.
 */
export function extractDiscriminatedAllOfMembers({
  allOfMembers,
  name,
  refs,
  narrowBase = false,
}: {
  allOfMembers: Array<SchemaObject | ReferenceObject>
  name: string | null | undefined
  refs: Refs
  /**
   * Also collects the child's discriminant values when the parent is a plain discriminated object, and keeps that parent in `members`.
   * The caller leaves it off for documents upgraded from Swagger 2.0 or OpenAPI 3.0.
   *
   * @default false
   */
  narrowBase?: boolean
}): {
  members: Array<SchemaObject | ReferenceObject>
  discriminantValues: Array<Discriminant>
} {
  const discriminantValues: Array<Discriminant> = []

  const members = allOfMembers.filter((item) => {
    const parent = isReference(item) && name ? refs.resolve<SchemaObject>(item.$ref, { report: false }) : undefined
    const discriminator = parent ? getDiscriminator(parent) : undefined
    if (!parent || !discriminator) return true

    const child = { parent, discriminator, childRef: `${refs.schemaPrefix}${name}`, refs }
    const keys = getChildKeys({ ...child, narrowBase })
    if (keys.length) discriminantValues.push(toDiscriminant({ ...child, keys }))

    return !isReplacedParent(child)
  })

  return { members, discriminantValues }
}
