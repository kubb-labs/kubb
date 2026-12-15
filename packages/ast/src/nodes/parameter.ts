import { nodeKinds } from '../constants.ts'
import { applyOptionality } from '../optionality.ts'
import type { ParameterNode } from '../generated/nodes.ts'

export type { ParameterLocation, ParameterNode, ParameterStyle } from '../generated/nodes.ts'

export type UserParameterNode = Pick<ParameterNode, 'name' | 'in' | 'schema'> & Partial<Omit<ParameterNode, 'kind' | 'name' | 'in' | 'schema'>>

/**
 * Creates a `ParameterNode`. `required` defaults to `false`, and the schema's
 * `optional`/`nullish` flags are derived from it.
 *
 * @example
 * ```ts
 * const param = createParameter({
 *   name: 'petId',
 *   in: 'path',
 *   required: true,
 *   schema: createSchema({ type: 'string' }),
 * })
 * ```
 */
export function createParameter(input: UserParameterNode): ParameterNode {
  const required = input.required ?? false

  return { ...input, required, schema: applyOptionality(input.schema, required), kind: nodeKinds.parameter }
}
