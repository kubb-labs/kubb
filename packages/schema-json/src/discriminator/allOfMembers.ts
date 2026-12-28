import { isDiscriminator, isReference } from '../schema.ts'
import { findDiscriminators, getDefaultMappingRef, getDiscriminator, getMappingKeys, toMappingRef } from './mapping.ts'
import { type DiscriminatorValue, propertyTypeOf, typedKeys } from './property.ts'
import type { Refs } from '../refs.ts'
import type { DiscriminatorObject, ReferenceObject, SchemaObject } from '../types.ts'

/**
 * Reads the discriminator property type from the parent, then from the child when the parent declares none.
 */
function discriminantTypeOf({ deref, propertyName, childRef, refs }: { deref: SchemaObject; propertyName: string; childRef: string; refs: Refs }): unknown {
  return propertyTypeOf({ schema: deref, propertyName, refs }) ?? propertyTypeOf({ schema: { $ref: childRef }, propertyName, refs })
}

/**
 * Reads the values a plain discriminated parent maps to `childRef`, or `undefined` when none map to it.
 */
function ownDiscriminantValues({
  deref,
  discriminator,
  childRef,
  refs,
}: {
  deref: SchemaObject
  discriminator: DiscriminatorObject
  childRef: string
  refs: Refs
}): { propertyName: string; values: Array<DiscriminatorValue> } | undefined {
  const own = Object.entries(discriminator.mapping ?? {}).filter(([, value]) => toMappingRef({ value, refs }) === childRef)
  const keys = getMappingKeys({ discriminator: { propertyName: discriminator.propertyName, mapping: Object.fromEntries(own) }, refs })
  if (!keys.length) return undefined

  const { propertyName } = discriminator
  const propertyType = discriminantTypeOf({ deref, propertyName, childRef, refs })

  return { propertyName, values: typedKeys({ keys: [...new Set(keys)], propertyType }) }
}

/**
 * Pairs the values a child maps to with the property type, read from the parent and then from the child.
 */
function mappedDiscriminantValues({
  deref,
  discriminator,
  childRef,
  values,
  refs,
}: {
  deref: SchemaObject
  discriminator: DiscriminatorObject
  childRef: string
  values: Array<string>
  refs: Refs
}): { propertyName: string; values: Array<DiscriminatorValue> } {
  const { propertyName } = discriminator
  const propertyType = discriminantTypeOf({ deref, propertyName, childRef, refs })

  return { propertyName, values: typedKeys({ keys: values, propertyType }) }
}

/**
 * Whether a `oneOf`/`anyOf` parent is replaced by the child's discriminant: when the child matched, or the union lists the child.
 */
function isReplacedParent({
  parentUnion,
  childRef,
  matched,
}: {
  parentUnion: ReadonlyArray<unknown> | undefined
  childRef: string
  matched: boolean
}): boolean {
  if (!parentUnion) return false

  return matched || parentUnion.some((member) => isReference(member) && member.$ref === childRef)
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
  discriminantValues: Array<{ propertyName: string; values: Array<DiscriminatorValue> }>
} {
  const discriminantValues: Array<{ propertyName: string; values: Array<DiscriminatorValue> }> = []

  const members = allOfMembers.filter((item) => {
    if (!isReference(item) || !name) return true
    const deref = refs.resolve<SchemaObject>(item.$ref, { report: false })
    const discriminator = deref && getDiscriminator(deref)
    const parentUnion = deref?.oneOf ?? deref?.anyOf
    if (!deref || !discriminator) return true

    const childRef = `${refs.schemaPrefix}${name}`
    if (isDiscriminator(deref) && !parentUnion) {
      const own = narrowBase ? ownDiscriminantValues({ deref, discriminator, childRef, refs }) : undefined
      if (own) discriminantValues.push(own)

      return true
    }

    // The default child accepts every value outside `mapping`, so it drops the parent like a mapped child but gets no discriminant.
    const isDefault = childRef === getDefaultMappingRef({ discriminator, refs })
    const values = isDefault ? [] : findDiscriminators({ mapping: discriminator.mapping, ref: childRef, refs })
    if (values.length) discriminantValues.push(mappedDiscriminantValues({ deref, discriminator, childRef, values, refs }))

    // Only a `oneOf`/`anyOf` parent is replaced by its discriminant; any other parent stays in the intersection.
    return !isReplacedParent({ parentUnion, childRef, matched: isDefault || values.length > 0 })
  })

  return { members, discriminantValues }
}
