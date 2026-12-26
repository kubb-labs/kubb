import { nodeKinds } from '../constants.ts'
import type { BaseNode } from './base.ts'
import type { HttpMethod, OperationNodeBase } from './operation.ts'
import { createRequestBody, type RequestBodyNode } from './requestBody.ts'

/**
 * AST node for one request the API sends to the consumer: an OpenAPI `webhooks.<name>.<method>` entry, or a
 * `callbacks.<name>.<expression>.<method>` entry of an operation. It carries the same request and response
 * fields as an operation, and lives in `InputNode.webhooks`, never in `operations`.
 *
 * @example A webhook
 * ```ts
 * const webhook: WebhookNode = {
 *   kind: 'Webhook',
 *   operationId: 'post_newPet',
 *   name: 'newPet',
 *   method: 'POST',
 *   tags: [],
 *   parameters: [],
 *   responses: [],
 * }
 * ```
 *
 * @example A callback of the `subscribe` operation
 * ```ts
 * const callback: WebhookNode = {
 *   kind: 'Webhook',
 *   operationId: 'subscribe_onData_post',
 *   name: 'onData',
 *   method: 'POST',
 *   callback: { expression: '{$request.body#/callbackUrl}', operationId: 'subscribe' },
 *   tags: [],
 *   parameters: [],
 *   responses: [],
 * }
 * ```
 */
export type WebhookNode = BaseNode &
  Omit<OperationNodeBase, 'kind' | 'servers'> & {
    /**
     * Node kind.
     */
    kind: 'Webhook'
    /**
     * Name of the webhook or callback in the source, such as the key under `webhooks`.
     */
    name: string
    /**
     * HTTP method the API sends the request with, like `'POST'`.
     */
    method: HttpMethod
    /**
     * Set for a callback: the operation that defines it, and where the API sends the request.
     */
    callback?: {
      /**
       * URL the API calls, as the source writes it. A runtime expression such as `{$request.body#/callbackUrl}` is not evaluated.
       */
      expression: string
      /**
       * `operationId` of the operation that defines the callback.
       */
      operationId: string
    }
  }

/**
 * A {@link WebhookNode} that an operation defines as a callback.
 */
export type CallbackNode = WebhookNode & { callback: NonNullable<WebhookNode['callback']> }

/**
 * Creates a `WebhookNode` with default empty arrays for `tags`, `parameters`, and `responses`.
 * The request body is normalized into a `RequestBodyNode`.
 *
 * @example
 * ```ts
 * const webhook = createWebhook({ operationId: 'post_newPet', name: 'newPet', method: 'POST' })
 * // tags, parameters, and responses are []
 * ```
 */
export function createWebhook(
  props: Pick<WebhookNode, 'operationId' | 'name' | 'method'> &
    Partial<Omit<WebhookNode, 'kind' | 'operationId' | 'name' | 'method' | 'requestBody'>> & {
      requestBody?: Omit<RequestBodyNode, 'kind'>
    },
): WebhookNode {
  const { requestBody, ...rest } = props

  return {
    tags: [],
    parameters: [],
    responses: [],
    ...rest,
    kind: nodeKinds.webhook,
    requestBody: requestBody ? createRequestBody(requestBody) : undefined,
  }
}
