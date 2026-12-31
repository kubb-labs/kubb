import { isRecord } from '@internals/utils'
import { structuralKeys } from './keywords.ts'
import { isReference } from './schema-checks.ts'
import type { ReferenceObject, SchemaObject } from './schema-object.ts'

/**
 * Returns `true` when `value` is a schema or `$ref` object. A JSON Schema boolean is not one.
 *
 * @example
 * ```ts
 * isSchema({ type: 'string' }) // true
 * isSchema(true) // false
 * ```
 */
export function isSchema(value: unknown): value is SchemaObject | ReferenceObject {
  return isRecord(value)
}

/**
 * Returns `value` when it is a schema, a `$ref` object or a JSON Schema boolean, and the empty schema for anything else.
 *
 * @example
 * ```ts
 * toSubschema(false) // false
 * toSubschema('nope') // {}
 * ```
 */
export function toSubschema(value: unknown): SchemaObject | ReferenceObject | boolean {
  return isSchema(value) || typeof value === 'boolean' ? value : {}
}

/**
 * Lists the schema and `$ref` objects of an `allOf`, `oneOf` or `anyOf`. A missing keyword gives an empty list.
 *
 * @example
 * ```ts
 * readMembers({ allOf: [{ type: 'string' }, { $ref: '#/components/schemas/Pet' }] }, 'allOf')
 * // [{ type: 'string' }, { $ref: '#/components/schemas/Pet' }]
 * ```
 */
export function readMembers(schema: SchemaObject, key: 'allOf' | 'oneOf' | 'anyOf'): Array<SchemaObject | ReferenceObject> {
  const members: unknown = schema[key]

  return Array.isArray(members) ? members.filter(isSchema) : []
}

/**
 * Whether the schema and its inline `allOf` members hold more than one distinct `pattern`. A value must match every one.
 */
export function hasSeveralPatterns(schema: SchemaObject): boolean {
  const patterns = [schema, ...readMembers(schema, 'allOf')]
    .map((item) => (isReference(item) ? undefined : item.pattern))
    .filter((pattern) => pattern !== undefined)

  return new Set(patterns).size > 1
}

function hasStructuralKeywords(fragment: SchemaObject): boolean {
  const keys: ReadonlySet<string> = structuralKeys

  return Object.keys(fragment).some((key) => keys.has(key))
}

/**
 * Flattens a keyword-only `allOf` into its parent schema.
 *
 * Only flattens when every member is a plain fragment, with no `$ref` and no structural keywords
 * (see `structuralKeys`). Outer schema values take precedence over fragment values. Returns the
 * original schema unchanged when flattening is unsafe.
 *
 * @example
 * ```ts
 * flattenSchema({ allOf: [{ description: 'A pet' }], type: 'object', properties: {} })
 * // { type: 'object', properties: {}, description: 'A pet' }
 * flattenSchema({ allOf: [{ $ref: '#/components/schemas/Pet' }] })
 * // returned unchanged, contains a $ref
 * ```
 */
export function flattenSchema(schema: SchemaObject): SchemaObject {
  if (!schema.allOf?.length) return schema

  const allOfFragments = readMembers(schema, 'allOf')
  if (allOfFragments.some((item) => isReference(item))) return schema
  if (allOfFragments.some(hasStructuralKeywords)) return schema
  // A node holds only one `pattern`, so several patterns stay an intersection.
  if (hasSeveralPatterns(schema)) return schema

  // Destructure `allOf` out instead of `delete merged.allOf`: a `delete` transitions the freshly
  // spread object into V8 dictionary (slow) mode, and this runs per `allOf` schema during parsing.
  const { allOf: _allOf, ...rest } = schema
  const merged: Record<string, unknown> = rest

  for (const fragment of allOfFragments) {
    for (const [key, value] of Object.entries(fragment)) {
      // A `null` on the schema, such as `default: null`, is a value and stays.
      if (merged[key] === undefined) merged[key] = value
    }
  }

  return merged
}
