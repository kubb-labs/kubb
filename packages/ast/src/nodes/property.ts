import { nodeKinds } from './node-kinds.ts'
import { applyOptionality } from './optionality.ts'
import type { BaseNode, Loose } from './base.ts'
import type { SchemaNode } from './schema.ts'

/**
 * AST node representing one named object property.
 *
 * @example
 * ```ts
 * const property: PropertyNode = {
 *   kind: 'Property',
 *   name: 'id',
 *   schema: createSchema({ type: 'integer' }),
 *   required: true,
 * }
 * ```
 */
export type PropertyNode = BaseNode & {
  kind: 'Property'
  /**
   * Property key.
   */
  name: string
  /**
   * Property schema.
   */
  schema: SchemaNode
  /**
   * Whether the property is required.
   */
  required: boolean
}

/**
 * Loosely-typed property accepted by `createProperty`, with `required` optional.
 */
export type UserPropertyNode = Pick<PropertyNode, 'name' | 'schema'> & Loose<Omit<PropertyNode, 'kind' | 'name' | 'schema'>>

/**
 * Creates a `PropertyNode`. `required` defaults to `false`, and the schema's
 * `optional`/`nullish` flags are derived from it.
 *
 * @example
 * ```ts
 * const property = createProperty({
 *   name: 'status',
 *   required: true,
 *   schema: createSchema({ type: 'string', nullable: true }),
 * })
 * // required=true, no optional/nullish
 * ```
 */
export function createProperty(input: UserPropertyNode): PropertyNode {
  const required = input.required ?? false

  return { ...input, required, schema: applyOptionality(input.schema, required), kind: nodeKinds.property }
}
