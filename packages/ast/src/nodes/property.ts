import { nodeKinds } from '../constants.ts'
import { applyOptionality } from '../optionality.ts'
import type { PropertyNode } from '../generated/nodes.ts'

export type { PropertyNode } from '../generated/nodes.ts'

/**
 * Loosely-typed property accepted by `createProperty`, with `required` optional.
 */
export type UserPropertyNode = Pick<PropertyNode, 'name' | 'schema'> & Partial<Omit<PropertyNode, 'kind' | 'name' | 'schema'>>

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
