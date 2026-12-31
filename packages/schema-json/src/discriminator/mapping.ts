import { isDiscriminator, isNamedSchema } from '../schema/schema-checks.ts'
import type { Refs } from '../schema/refs.ts'
import type { DiscriminatorObject, SchemaObject } from '../schema/schema-object.ts'
import { readMembers } from '../schema/subschemas.ts'

// OpenAPI allows a bare schema name, such as `Dog`, as a mapping value.
function toMappingRef({ value, refs }: { value: string; refs: Refs }): string {
  return value.includes('/') ? value : `${refs.schemaPrefix}${value}`
}

/**
 * Returns the `$ref` of an OpenAPI 3.2 `defaultMapping`, written as a schema name or a `$ref`; `undefined` when none.
 */
export function getDefaultMappingRef({ discriminator, refs }: { discriminator: DiscriminatorObject | undefined; refs: Refs }): string | undefined {
  const value = discriminator?.defaultMapping
  if (!value) return undefined

  return toMappingRef({ value, refs })
}

/**
 * Returns every discriminator key whose mapping value matches `ref`, in mapping order.
 * A bare schema name in the mapping matches the ref of the schema with that name.
 *
 * A mapping may point several keys at the same schema, in which case the member has to be
 * narrowed to all of them — keeping only the first would drop the rest from the union.
 *
 * @example
 * ```ts
 * findDiscriminators({ mapping: { dog: '#/components/schemas/Dog', hound: '#/components/schemas/Dog' }, ref: '#/components/schemas/Dog', refs }) // ['dog', 'hound']
 * ```
 */
export function findDiscriminators({
  mapping,
  ref,
  refs,
}: {
  mapping: Record<string, string> | undefined
  ref: string | undefined
  refs: Refs
}): Array<string> {
  if (!mapping || !ref) return []
  return Object.entries(mapping)
    .filter(([, value]) => toMappingRef({ value, refs }) === ref)
    .map(([key]) => key)
}

/**
 * Finds the discriminator a schema declares itself or through an inline `allOf` member.
 */
export function getDiscriminator(schema: SchemaObject): DiscriminatorObject | undefined {
  return (isDiscriminator(schema) ? schema : readMembers(schema, 'allOf').find(isDiscriminator))?.discriminator
}

/**
 * Lists the mapping keys of a discriminator plus the keys of the nested discriminators its mapped
 * schemas declare on the same property, so a root `$type` accepts values from every level.
 */
export function getMappingKeys({
  discriminator: { propertyName, mapping },
  refs,
  seen = new Set<string>(),
}: {
  discriminator: DiscriminatorObject
  refs: Refs
  seen?: Set<string>
}): Array<string> {
  return Object.entries(mapping ?? {}).flatMap(([key, value]) => {
    const target = toMappingRef({ value, refs })
    if (seen.has(target)) return [key]
    seen.add(target)

    const resolved = refs.resolve<SchemaObject>(target, { report: false })
    const nested = resolved && getDiscriminator(resolved)

    return nested?.propertyName === propertyName ? [key, ...getMappingKeys({ discriminator: nested, refs, seen })] : [key]
  })
}

function declaresValues(property: unknown): boolean {
  return !!property && typeof property === 'object' && ('enum' in property || 'const' in property)
}

/**
 * Adds the schema's own name to the mapping keys when it is a named component whose discriminator
 * property is a string or has no declared type and no `enum` or `const`, since a base without a child is valid on its own.
 * The caller skips documents upgraded from Swagger 2.0 or OpenAPI 3.0.
 */
export function includeOwnName({
  keys,
  propertyType,
  schema,
  name,
  definitions,
}: {
  keys: Array<string>
  propertyType: unknown
  schema: SchemaObject
  name: string | null | undefined
  definitions: Record<string, unknown> | undefined
}): Array<string> {
  if (!name || keys.includes(name) || !isNamedSchema({ definitions, name, schema })) return keys
  if (propertyType !== undefined && propertyType !== 'string') return keys
  const propertyName = schema.discriminator?.propertyName
  if (propertyName !== undefined && declaresValues(schema.properties?.[propertyName])) return keys

  return [...keys, name]
}
