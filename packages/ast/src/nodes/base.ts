import type { ValueOf } from '@internals/utils'
import type { nodeKinds } from './node-kinds.ts'

/**
 * `kind` values used by AST nodes.
 *
 * @example
 * ```ts
 * const kind: NodeKind = 'Schema'
 * ```
 */
export type NodeKind = ValueOf<typeof nodeKinds>

/**
 * Base shape shared by all AST nodes.
 *
 * @example
 * ```ts
 * const base: BaseNode = { kind: 'Input' }
 * ```
 */
export type BaseNode = {
  /**
   * Node discriminator.
   */
  kind: NodeKind
  /**
   * Where the node comes from in the input, in the form the adapter's `locate` reads. Document
   * adapters such as OpenAPI and AsyncAPI use an RFC 6901 JSON pointer, for example
   * `#/components/schemas/Pet`. Plugins can copy it to the code nodes they emit.
   */
  pointer?: string | undefined
}

/**
 * `Partial<T>` whose keys also take an explicit `undefined`, for factory inputs that callers build from optional values.
 */
export type Loose<T> = { [K in keyof T]?: T[K] | undefined }

/** `Omit` applied to each member of a union, so the union survives. */
export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

/** Builds a `createX` factory for a node whose only computed field is `kind`. */
export function nodeFactory<T extends BaseNode>(kind: T['kind']): (input: Omit<T, 'kind'>) => T {
  return (input) => {
    const node = { ...input, kind }
    return node as T
  }
}
