import type { BaseNode } from '../generated/nodes.ts'

export type { BaseNode, NodeKind } from '../generated/nodes.ts'

/** `Omit` applied to each member of a union, so the union survives. */
export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

/** Builds a `createX` factory for a node whose only computed field is `kind`. */
export function nodeFactory<T extends BaseNode>(kind: T['kind']): (input: Omit<T, 'kind'>) => T {
  return (input) => {
    const node = { ...input, kind }
    return node as T
  }
}
