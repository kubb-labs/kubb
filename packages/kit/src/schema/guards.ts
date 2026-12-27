import type { Keywords } from './keywords.ts'
import type { SchemaDocument, SchemaObject } from './types.ts'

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
 * Whether the schema allows `null`: by a keyword of the spec, or by its `type`. A sibling `enum` without `null` makes a schema
 * with a `null` type non-nullable.
 */
export function isNullable(schema: SchemaObject | undefined, keywords: Keywords): boolean {
  if (!schema) return false
  if (keywords.allowsNull(schema)) return true
  const { type } = schema
  const hasNullType = type === 'null' || (Array.isArray(type) && type.includes('null'))

  return hasNullType && !(Array.isArray(schema.enum) && !schema.enum.includes(null))
}

/**
 * Returns `true` when a schema is a raw binary payload.
 */
export function isBinary(schema: SchemaObject): boolean {
  return (
    schema.contentMediaType === 'application/octet-stream' && schema.contentEncoding === undefined && (schema.type === undefined || schema.type === 'string')
  )
}
