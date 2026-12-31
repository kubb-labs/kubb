import { isRecord } from '@internals/utils'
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
