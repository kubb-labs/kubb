import type { DiscriminatorObject, SchemaDocument, SchemaObject } from './types.ts'

const schemaOrigins = new WeakMap<object, SchemaObject>()

/**
 * Records that `copy` is a rewritten copy of `source`, so {@link isComponentSchema} still finds the component behind it.
 */
export function trackSchemaCopy({ copy, source }: { copy: SchemaObject; source: SchemaObject }): void {
  schemaOrigins.set(copy, schemaOrigins.get(source) ?? source)
}

/**
 * Returns `true` when `schema`, or the schema it was copied from, is the component schema registered under `name`.
 */
export function isComponentSchema({ document, name, schema }: { document: SchemaDocument; name: string | null | undefined; schema: SchemaObject }): boolean {
  return !!name && document.components?.schemas?.[name] === (schemaOrigins.get(schema) ?? schema)
}

/**
 * Returns `true` when a schema should be treated as nullable.
 *
 * Recognizes all nullable signals across OAS versions: `nullable: true` (OAS 3.0),
 * `x-nullable: true` (vendor extension), `type: 'null'`, and `type: ['null', ...]` (OAS 3.1).
 * A sibling `enum` without `null` makes the schema non-nullable. The loader adds `null` to the enum of a
 * schema upgraded from 3.0, where `nullable` allows `null` next to an `enum` without it.
 */
export function isNullable(schema?: SchemaObject & { 'x-nullable'?: boolean }): boolean {
  const explicitNullable = schema?.nullable ?? schema?.['x-nullable']
  if (explicitNullable === true) return true

  const schemaType = schema?.type
  const typeAllowsNull = schemaType === 'null' || (Array.isArray(schemaType) && schemaType.includes('null'))
  if (typeAllowsNull && Array.isArray(schema?.enum) && !schema.enum.includes(null)) return false

  return typeAllowsNull
}

/**
 * Returns `true` when `obj` is a schema with a structured OAS 3.x `discriminator` object that names a
 * `propertyName`, excluding the Swagger 2 string form and a 3.2 discriminator that only sets `defaultMapping`.
 */
export function isDiscriminator(obj?: unknown): obj is SchemaObject & { discriminator: DiscriminatorObject } {
  const discriminator = (obj as Record<string, unknown> | undefined)?.['discriminator']
  return !!discriminator && typeof discriminator === 'object' && typeof (discriminator as DiscriminatorObject).propertyName === 'string'
}

/**
 * Returns `true` when a schema is a raw binary payload.
 */
export function isBinary(schema: SchemaObject): boolean {
  return (
    schema.contentMediaType === 'application/octet-stream' && schema.contentEncoding === undefined && (schema.type === undefined || schema.type === 'string')
  )
}
