import type { OperationNode } from '@kubb/ast'

/**
 * The `resolveName` key for a declaration an operation owns. It starts from the `pointer`, which a macro that renames the
 * operation keeps.
 *
 * @example
 * ```ts
 * resolver.resolveName({ key: operationKey(node, 'param', 'query'), name: 'ListPetsQuery' })
 * ```
 */
export function operationKey(node: OperationNode, ...scope: Array<string | number>): Array<string | undefined> {
  const source = node.pointer ? [node.pointer] : [node.method, node.path]
  return ['operation', ...source, ...scope.map(String)]
}
