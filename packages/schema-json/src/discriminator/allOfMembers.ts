import { isDiscriminator, isReference } from '../schema.ts'
import { findDiscriminators, getDefaultMappingRef, getDiscriminator, getMappingKeys } from './mapping.ts'
import { type DiscriminatorValue, propertyTypeOf, typedKeys } from './property.ts'
import type { Refs } from '../refs.ts'
import type { DiscriminatorObject, ReferenceObject, SchemaObject } from '../types.ts'

type Discriminant = { propertyName: string; values: Array<DiscriminatorValue> }

/**
 * Lists the mapping keys that lead to `childRef`, plus the keys of the discriminators nested below it.
 */
function getOwnKeys({ discriminator, childRef, refs }: { discriminator: DiscriminatorObject; childRef: string; refs: Refs }): Array<string> {
  const { propertyName, mapping } = discriminator
  const own = findDiscriminators({ mapping, ref: childRef, refs }).map((key) => [key, childRef])

  return [...new Set(getMappingKeys({ discriminator: { propertyName, mapping: Object.fromEntries(own) }, refs }))]
}

/**
 * Gives the mapping keys the type of the discriminator property, read from the parent, then from the child when the parent declares none.
 */
function toDiscriminant({
  parent,
  propertyName,
  childRef,
  keys,
  refs,
}: {
  parent: SchemaObject
  propertyName: string
  childRef: string
  keys: Array<string>
  refs: Refs
}): Discriminant {
  const propertyType = propertyTypeOf({ schema: parent, propertyName, refs }) ?? propertyTypeOf({ schema: { $ref: childRef }, propertyName, refs })

  return { propertyName, values: typedKeys({ keys, propertyType }) }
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
    if (!isReference(item) || !name) return true
    const parent = refs.resolve<SchemaObject>(item.$ref, { report: false })
    const discriminator = parent && getDiscriminator(parent)
    if (!parent || !discriminator) return true

    const { propertyName, mapping } = discriminator
    const childRef = `${refs.schemaPrefix}${name}`
    const union = parent.oneOf ?? parent.anyOf
    if (isDiscriminator(parent) && !union) {
      const keys = narrowBase ? getOwnKeys({ discriminator, childRef, refs }) : []
      if (keys.length) discriminantValues.push(toDiscriminant({ parent, propertyName, childRef, keys, refs }))

      return true
    }

    // The default child accepts every value outside `mapping`, so it drops the parent like a mapped child but gets no discriminant.
    const isDefault = childRef === getDefaultMappingRef({ discriminator, refs })
    const keys = isDefault ? [] : findDiscriminators({ mapping, ref: childRef, refs })
    if (keys.length) discriminantValues.push(toDiscriminant({ parent, propertyName, childRef, keys, refs }))

    // Only a `oneOf`/`anyOf` parent is replaced by its discriminant; any other parent stays in the intersection.
    if (!union) return true
    const isChild = isDefault || keys.length > 0 || union.some((member) => isReference(member) && member.$ref === childRef)
    return !isChild
  })

  return { members, discriminantValues }
}
