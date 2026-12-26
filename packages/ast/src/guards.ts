import type { CallbackNode, HttpOperationNode, OperationNode, ReceivedOperationNode } from './nodes/operation.ts'
import type { SchemaNode, SchemaNodeByType } from './nodes/schema.ts'

/**
 * Narrows a `SchemaNode` to the variant that matches `type`.
 *
 * @example
 * ```ts
 * const schema = createSchema({ type: 'string' })
 * const stringNode = narrowSchema(schema, 'string') // StringSchemaNode | null
 * ```
 */
export function narrowSchema<T extends SchemaNode['type']>(node: SchemaNode | undefined, type: T): SchemaNodeByType[T] | null {
  return node?.type === type ? (node as SchemaNodeByType[T]) : null
}

/**
 * Narrows an `OperationNode` to an `HttpOperationNode` so `method` and `path` are present.
 *
 * @example
 * ```ts
 * if (ast.http.isOperation(node)) {
 *   console.log(node.method, node.path)
 * }
 * ```
 */
export function isHttpOperationNode(node: OperationNode): node is HttpOperationNode {
  return node.path !== undefined && (node.protocol === 'http' || node.method !== undefined)
}

/**
 * Narrows an `OperationNode` to one the API starts: a webhook, a callback, or a received message.
 *
 * @example
 * ```ts
 * if (ast.operation.isReceived(node)) {
 *   console.log(node.name, node.address)
 * }
 * ```
 */
export function isReceivedOperationNode(node: OperationNode): node is ReceivedOperationNode {
  return node.direction === 'receive'
}

/**
 * Narrows an `OperationNode` to a `CallbackNode`, the received operation another operation defines.
 *
 * @example
 * ```ts
 * if (ast.operation.isCallback(node)) {
 *   console.log(node.address, node.callback.operationId)
 * }
 * ```
 */
export function isCallbackNode(node: OperationNode): node is CallbackNode {
  return node.direction === 'receive' && node.callback !== undefined
}
