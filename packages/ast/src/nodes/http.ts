import type { HttpOperationNode, OperationNode } from './operation.ts'

/**
 * Whether an operation has a `method` and a `path`. Every operation does, so only a plugin that also supports Kubb v5 needs this check.
 */
export function isOperation(node: OperationNode): node is HttpOperationNode {
  return node.protocol === 'http' || (node.method !== undefined && node.path !== undefined)
}
