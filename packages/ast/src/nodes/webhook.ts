import { nodeKinds } from '../constants.ts'
import type { BaseNode } from './base.ts'
import type { HttpMethod, OperationNodeBase } from './operation.ts'
import { createRequestBody, type RequestBodyNode } from './requestBody.ts'

/**
 * Fields shared by every webhook, regardless of transport.
 */
export type WebhookNodeBase = BaseNode &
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
     * Where the API sends the message, as the source writes it: a URL, a channel, or a runtime expression such as
     * `{$request.body#/callbackUrl}`, which is not evaluated. Absent when the source names none, as for an OpenAPI webhook.
     */
    address?: string
    /**
     * Set for a callback: the operation that defines it.
     */
    callback?: {
      /**
       * `operationId` of the operation that defines the callback.
       */
      operationId: string
    }
  }

/**
 * Webhook sent over HTTP. `method` is guaranteed.
 */
export type HttpWebhookNode = WebhookNodeBase & {
  /**
   * Transport the webhook is sent over.
   */
  protocol?: 'http'
  /**
   * HTTP method the API sends the request with, like `'POST'`.
   */
  method: HttpMethod
}

/**
 * Message sent over a non-HTTP transport, such as a queue or a socket. HTTP-only fields are forbidden.
 */
export type GenericWebhookNode = WebhookNodeBase & {
  protocol?: never
  method?: never
}

/**
 * AST node for one message the API sends to the consumer: an OpenAPI `webhooks.<name>.<method>` entry, or a
 * `callbacks.<name>.<expression>.<method>` entry of an operation. It carries the same request and response
 * fields as an operation, and lives in `InputNode.webhooks`, never in `operations`.
 *
 * Discriminated on `protocol`, like an `OperationNode`: an {@link HttpWebhookNode} guarantees `method`, while a
 * {@link GenericWebhookNode} omits it. Narrow with `ast.http.isWebhook(node)` before reading `method`.
 *
 * @example A webhook
 * ```ts
 * const webhook: WebhookNode = {
 *   kind: 'Webhook',
 *   operationId: 'post_newPet',
 *   name: 'newPet',
 *   protocol: 'http',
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
 *   protocol: 'http',
 *   method: 'POST',
 *   address: '{$request.body#/callbackUrl}',
 *   callback: { operationId: 'subscribe' },
 *   tags: [],
 *   parameters: [],
 *   responses: [],
 * }
 * ```
 */
export type WebhookNode = HttpWebhookNode | GenericWebhookNode

/**
 * A {@link WebhookNode} that an operation defines as a callback.
 */
export type CallbackNode = WebhookNode & { callback: NonNullable<WebhookNode['callback']> }

/**
 * Creates a `WebhookNode` with default empty arrays for `tags`, `parameters`, and `responses`.
 * A webhook with a `method` is tagged with `protocol: 'http'`, and the request body is normalized into a `RequestBodyNode`.
 *
 * @example
 * ```ts
 * const webhook = createWebhook({ operationId: 'post_newPet', name: 'newPet', method: 'POST' })
 * // tags, parameters, and responses are []
 * ```
 */
export function createWebhook(
  props: Pick<HttpWebhookNode, 'operationId' | 'name' | 'method'> &
    Partial<Omit<HttpWebhookNode, 'kind' | 'operationId' | 'name' | 'method' | 'requestBody'>> & {
      requestBody?: Omit<RequestBodyNode, 'kind'>
    },
): HttpWebhookNode
export function createWebhook(
  props: Pick<GenericWebhookNode, 'operationId' | 'name'> &
    Partial<Omit<GenericWebhookNode, 'kind' | 'operationId' | 'name' | 'requestBody'>> & {
      requestBody?: Omit<RequestBodyNode, 'kind'>
    },
): GenericWebhookNode
export function createWebhook(props: {
  operationId: string
  name: string
  method?: HttpMethod
  requestBody?: Omit<RequestBodyNode, 'kind'>
  [key: string]: unknown
}): WebhookNode {
  const { requestBody, ...rest } = props

  const node = {
    tags: [],
    parameters: [],
    responses: [],
    ...rest,
    kind: nodeKinds.webhook,
    ...(rest.method !== undefined ? { protocol: 'http' as const } : {}),
    requestBody: requestBody ? createRequestBody(requestBody) : undefined,
  }

  return node as WebhookNode
}
