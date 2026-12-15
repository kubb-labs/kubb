import { nodeKinds } from '../constants.ts'
import type { InputNode } from './generated.ts'

export type {
  AuthCredential,
  AuthRequirement,
  AuthScheme,
  ExternalDocs,
  InputMeta,
  InputNode,
  InputServer,
  InputServerVariable,
  InputTag,
  OAuthFlow,
} from './generated.ts'

/**
 * Creates an `InputNode`, defaulting `schemas`/`operations` to empty arrays and `meta` to an empty
 * object. Every call allocates fresh defaults so no two inputs share them.
 *
 * @example
 * ```ts
 * const input = createInput()
 * // { kind: 'Input', schemas: [], operations: [] }
 * ```
 */
export function createInput(overrides: Partial<Omit<InputNode, 'kind'>> = {}): InputNode {
  return { schemas: [], operations: [], meta: {}, ...overrides, kind: nodeKinds.input }
}
