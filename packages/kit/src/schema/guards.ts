import { isReference, metaDataKeys } from '@internals/utils'
import { schemaKeywords } from './constants.ts'
import type { Refs } from './refs.ts'
import type { SchemaNames } from './schemaParser.ts'
import type { SchemaObject } from './types.ts'

const schemaOrigins = new WeakMap<object, SchemaObject>()

/**
 * Records that `copy` is a rewritten copy of `source`, so {@link getNamedRef} still finds the schema behind it.
 */
export function trackSchemaCopy({ copy, source }: { copy: SchemaObject; source: SchemaObject }): void {
  schemaOrigins.set(copy, schemaOrigins.get(source) ?? source)
}

/**
 * Returns the `$ref` of `schema` when it, or the schema it was copied from, is the schema of the spec with the name `name`,
 * and not a part of it.
 */
export function getNamedRef({
  names,
  refs,
  name,
  schema,
}: {
  names: SchemaNames | undefined
  refs: Refs
  name: string | null | undefined
  schema: SchemaObject
}): string | undefined {
  const ref = name ? names?.getRef(name) : undefined

  return ref && refs.resolve(ref, { report: false }) === (schemaOrigins.get(schema) ?? schema) ? ref : undefined
}

/**
 * Whether the schema allows `null` by its `type`. A sibling `enum` without `null` makes a schema with a `null` type non-nullable.
 */
export function isNullable(schema: SchemaObject | undefined): boolean {
  if (!schema) return false
  const { type } = schema
  const hasNullType = type === 'null' || (Array.isArray(type) && type.includes('null'))

  return hasNullType && !(Array.isArray(schema.enum) && !schema.enum.includes(null))
}

const conditionKeys: ReadonlySet<string> = new Set(['if', 'then', 'else'])

// A keyword that JSON Schema does not have, such as one a spec adds. A rule of the adapter reads it.
function isUnknown(key: string): boolean {
  return !schemaKeywords.has(key) && !key.startsWith('x-')
}

/**
 * Whether the key is an annotation, or a condition, which the parser reads on its own.
 */
export function isAnnotation(key: string): boolean {
  return metaDataKeys.has(key) || conditionKeys.has(key) || isUnknown(key)
}

/**
 * Whether the key only describes a schema, so leaving the schema out loses no validation.
 */
export function isDescription(key: string): boolean {
  return metaDataKeys.has(key) || !schemaKeywords.has(key)
}

/**
 * Whether an `allOf` member holds only annotations and conditions.
 */
export function isAnnotationMember(member: unknown): member is SchemaObject {
  return !!member && typeof member === 'object' && !isReference(member) && Object.keys(member).every(isAnnotation)
}

/**
 * Copies the keywords JSON Schema does not have from the `allOf` members that only describe onto the schema, so a rule of
 * the adapter reads them there. The schema's own values win.
 */
export function hoistAnnotations(schema: SchemaObject): SchemaObject {
  const members = schema.allOf
  if (!members || members.length < 2) return schema
  const hoisted: Record<string, unknown> = {}
  let count = 0
  for (const member of members) {
    if (!isAnnotationMember(member)) continue
    count++
    for (const key in member) if (isUnknown(key) && !(key in schema)) hoisted[key] = (member as Record<string, unknown>)[key]
  }
  if (count === members.length || !Object.keys(hoisted).length) return schema
  const copy: SchemaObject = { ...hoisted, ...schema }
  trackSchemaCopy({ copy, source: schema })

  return copy
}

/**
 * Returns `true` when a schema is a raw binary payload.
 */
export function isBinary(schema: SchemaObject): boolean {
  return (
    schema.contentMediaType === 'application/octet-stream' && schema.contentEncoding === undefined && (schema.type === undefined || schema.type === 'string')
  )
}
