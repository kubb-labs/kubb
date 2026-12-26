import type { HttpOperationNode, OperationNode } from './nodes/operation.ts'
import type { SchemaNode, SchemaNodeByType } from './nodes/schema.ts'
import type { CallbackNode, HttpWebhookNode, WebhookNode } from './nodes/webhook.ts'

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
  return node.protocol === 'http' || (node.method !== undefined && node.path !== undefined)
}

/**
 * Narrows a `WebhookNode` to a `CallbackNode`, the kind an operation defines, so `callback` is present.
 *
 * @example
 * ```ts
 * if (ast.http.isCallback(node)) {
 *   console.log(node.address, node.callback.operationId)
 * }
 * ```
 */
export function isCallbackNode(node: WebhookNode): node is CallbackNode {
  return node.callback !== undefined
}

/**
 * Narrows a `WebhookNode` to an `HttpWebhookNode` so `method` is present.
 *
 * @example
 * ```ts
 * if (ast.http.isWebhook(node)) {
 *   console.log(node.method)
 * }
 * ```
 */
export function isHttpWebhookNode(node: WebhookNode): node is HttpWebhookNode {
  return node.protocol === 'http' || node.method !== undefined
}
