import { isReference } from '../schema/schema-checks.ts'
import type { Refs } from '../context/refs.ts'
import type { ReferenceObject, SchemaObject } from '../schema/schema-object.ts'
import { isSchema, readMembers } from '../schema/subschemas.ts'

export type DiscriminatorValue = string | number | boolean

/**
 * Turns string mapping keys into the discriminator property's type when they parse cleanly.
 */
export function typedKeys({ keys, propertyType }: { keys: Array<string>; propertyType: unknown }): Array<DiscriminatorValue> {
  return keys.map((key) => {
    if (propertyType === 'integer' || propertyType === 'number') {
      const value = Number(key)
      return key.trim() !== '' && Number.isFinite(value) ? value : key
    }
    if (propertyType === 'boolean') {
      const lower = key.toLowerCase()
      return lower === 'true' ? true : lower === 'false' ? false : key
    }
    return key
  })
}

/**
 * Follows one `$ref`, and returns any other value as is. It does not report a missing target, which is no error in a lookup.
 */
export function lookUp(value: unknown, refs: Refs): SchemaObject | undefined {
  const target: unknown = isReference(value) ? refs.resolve(value.$ref, { report: false }) : value

  // The document is outside input, so a `null` entry or target counts as no schema.
  return isSchema(target) ? target : undefined
}

/**
 * Reads the declared `type` of `propertyName` on a schema, following `$ref`s and `allOf` members.
 * A nullable array such as `['integer', 'null']` reads as its one non-null type.
 */
export function propertyTypeOf({
  schema,
  propertyName,
  refs,
  seen = new Set<string>(),
}: {
  schema: SchemaObject | ReferenceObject | undefined
  propertyName: string
  refs: Refs
  seen?: Set<string>
}): unknown {
  if (schema && isReference(schema)) {
    if (seen.has(schema.$ref)) return undefined
    seen.add(schema.$ref)
  }

  const resolved = lookUp(schema, refs)
  const type =
    lookUp(resolved?.properties?.[propertyName], refs)?.type ??
    (resolved ? readMembers(resolved, 'allOf') : []).map((member) => propertyTypeOf({ schema: member, propertyName, refs, seen })).find(Boolean)
  const nonNull = Array.isArray(type) ? type.filter((t) => t !== 'null') : []

  return nonNull.length === 1 ? nonNull[0] : type
}

function pins(schema: SchemaObject): boolean {
  return Array.isArray(schema.enum) || schema.const !== undefined
}

/** Whether a property schema allows only literal values. The nullable form `anyOf: [{ enum }, { type: 'null' }]` does too. */
function pinsLiterals(property: SchemaObject | undefined): boolean {
  if (!property) return false
  if (pins(property)) return true
  const declared: unknown = property.anyOf ?? property.oneOf
  const branches = Array.isArray(declared) ? declared : []
  // A boolean member, such as `true`, allows values that are not literals.
  if (!branches.every(isSchema)) return false
  // A branch that allows only `null` does not count, also when it holds a `$ref`.
  const members = branches.filter((member) => !('type' in member) || member.type !== 'null')

  return members.length > 0 && members.every(pins)
}

/** Whether the schema, or a schema it composes, pins `propertyName` to literal values. `seen` holds the `$ref`s already followed. */
export function pinsProperty({ schema, propertyName, refs, seen }: { schema: unknown; propertyName: string; refs: Refs; seen: Set<string> }): boolean {
  if (isReference(schema)) {
    if (seen.has(schema.$ref)) return false
    seen.add(schema.$ref)
  }
  const target = lookUp(schema, refs)
  if (!target) return false
  if (pinsLiterals(lookUp(target.properties?.[propertyName], refs))) return true
  const composed = target.allOf ?? target.oneOf ?? target.anyOf ?? []

  return composed.some((member) => pinsProperty({ schema: member, propertyName, refs, seen }))
}
