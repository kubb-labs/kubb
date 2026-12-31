import { isObject, pickStrings } from '@internals/utils'
import type { ast } from '@kubb/kit'
import type { DiscriminatorObject, ReferenceObject, SchemaObject } from './schema-object.ts'

const schemaOrigins = new WeakMap<object, SchemaObject>()

/**
 * Records that `copy` is a rewritten copy of `source`, so {@link isNamedSchema} still finds the schema behind it.
 */
export function trackSchemaCopy({ copy, source }: { copy: SchemaObject; source: SchemaObject }): void {
  schemaOrigins.set(copy, schemaOrigins.get(source) ?? source)
}

/**
 * Returns `true` when `schema`, or the schema it was copied from, is the one `definitions` holds under `name`.
 */
export function isNamedSchema({
  definitions,
  name,
  schema,
}: {
  definitions: Record<string, unknown> | undefined
  name: string | undefined
  schema: SchemaObject
}): boolean {
  return !!name && definitions?.[name] === (schemaOrigins.get(schema) ?? schema)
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
 * The `default` of a schema. A `null` default on a nullable schema is left out, since `nullable` already says the value can be `null`.
 */
export function getDefault({ schema, nullable }: { schema: SchemaObject; nullable: boolean | undefined }): unknown {
  return schema.default === null && nullable ? undefined : schema.default
}

export function getExternalDocs(source: unknown): ast.ExternalDocs | undefined {
  const docs = pickStrings(source, ['url', 'description'])
  return docs?.url ? { url: docs.url, ...(docs.description !== undefined && { description: docs.description }) } : undefined
}

/**
 * Returns the `x-*` keys of `source` as-is, or `undefined` when there are none.
 */
export function pickExtensions(source: object | undefined): Record<string, unknown> | undefined {
  if (!isObject(source)) return undefined
  // Runs on every schema, and most have no `x-` key, so it reads the keys alone instead of a key-value pair per key.
  const keys = Object.keys(source).filter((key) => key.startsWith('x-'))
  if (!keys.length) return undefined

  return Object.fromEntries(keys.map((key) => [key, source[key]]))
}

/**
 * Returns `true` when `obj` is an OpenAPI `$ref` pointer object.
 */
export function isReference(obj?: unknown): obj is ReferenceObject {
  return !!obj && typeof obj === 'object' && '$ref' in obj
}

/**
 * Returns `true` when `obj` is a schema with a structured OAS 3.x `discriminator` object that names a
 * `propertyName`, excluding the Swagger 2 string form and a 3.2 discriminator that only sets `defaultMapping`.
 */
export function isDiscriminator(obj?: unknown): obj is SchemaObject & { discriminator: DiscriminatorObject } {
  const discriminator = isObject(obj) ? obj['discriminator'] : undefined
  return isObject(discriminator) && typeof discriminator['propertyName'] === 'string'
}

/**
 * Returns `true` when a schema is a raw binary payload.
 */
export function isBinary(schema: SchemaObject): boolean {
  return (
    schema.contentMediaType === 'application/octet-stream' && schema.contentEncoding === undefined && (schema.type === undefined || schema.type === 'string')
  )
}

/**
 * Reads schema examples as an array. OAS 3.1 uses an `examples` array, but specs (including ones
 * labeled 3.1) still use the singular OAS 3.0 `example`, which the upgrader only converts on the
 * 3.0 -> 3.1 hop. Normalize both into one array so the AST node exposes only `examples`.
 */
export function extractExamples(schema: SchemaObject): Array<unknown> | undefined {
  if (Array.isArray(schema.examples)) return schema.examples
  return schema.example !== undefined ? [schema.example] : undefined
}
