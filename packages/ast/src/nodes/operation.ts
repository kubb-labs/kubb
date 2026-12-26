import { nodeKinds } from '../constants.ts'
import type { BaseNode } from './base.ts'
import type { AuthRequirement, ExternalDocs, InputServer } from './input.ts'
import type { ParameterNode } from './parameter.ts'
import { createRequestBody, type RequestBodyNode } from './requestBody.ts'
import type { ResponseNode } from './response.ts'

/**
 * HTTP method an operation responds to. `QUERY` is the safe, idempotent method with a request body
 * from RFC 10008, declared with the `query` field of an OpenAPI 3.2 path item. Any other name is a
 * method the source declares outside this fixed set, in the capitalization it is sent with.
 */
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS' | 'TRACE' | 'QUERY' | (string & {})

/**
 * A transport other than HTTP that an operation can use. `'http'` is set on an HTTP operation instead, sent or
 * received, so `node.protocol === 'http'` guarantees `method`.
 */
export type OperationProtocol = 'kafka' | 'mqtt' | 'amqp' | 'nats' | 'ws' | 'grpc' | 'graphql' | 'jsonrpc'

/**
 * Who starts an operation: the consumer (`'send'`) or the API (`'receive'`).
 */
export type OperationDirection = 'send' | 'receive'

/**
 * Fields shared by every operation, regardless of transport.
 */
export type OperationNodeBase = BaseNode & {
  /**
   * Node kind.
   */
  kind: 'Operation'
  /**
   * Stable identifier for the operation.
   */
  operationId: string
  /**
   * Group labels for the operation.
   */
  tags: Array<string>
  /**
   * Short one-line operation summary.
   */
  summary?: string
  /**
   * Full operation description.
   */
  description?: string
  /**
   * Marks the operation as deprecated.
   */
  deprecated?: boolean
  externalDocs?: ExternalDocs
  /**
   * Query, path, header, and cookie parameters for the operation.
   */
  parameters: Array<ParameterNode>
  /**
   * Request body for the operation.
   */
  requestBody?: RequestBodyNode
  /**
   * Operation responses.
   */
  responses: Array<ResponseNode>
  /**
   * Vendor extensions (`x-*` keys) from the source operation, copied as-is. Absent when the source has none.
   */
  extensions?: Record<string, unknown>
  /** The operation's own `servers`, else its path item's, such as an upload host. Absent when neither declares any. */
  servers?: Array<InputServer>
  /**
   * Ways to authenticate, from the operation or else the document. Any one entry is enough. `[]` means no auth.
   */
  auth?: Array<AuthRequirement>
  /**
   * Who starts the exchange. `'send'` is a call the consumer makes. `'receive'` is a request or message the API
   * sends to the consumer, such as an OpenAPI webhook or callback. Absent means `'send'`.
   */
  direction?: OperationDirection
  /**
   * Name of a received operation in the source, such as the key under `webhooks` or `callbacks`.
   */
  name?: string
  /**
   * Where a received message goes, as the source writes it: a URL, a channel, or a runtime expression such as
   * `{$request.body#/callbackUrl}`, which is not evaluated. Absent when the source names none, as for an OpenAPI webhook.
   */
  address?: string
  /**
   * Protocol-specific settings the shared fields have no place for, keyed by protocol and kept as the source writes them.
   * Absent when the source has none.
   *
   * @example
   * ```ts
   * bindings: { kafka: { groupId: 'billing' }, mqtt: { qos: 1 } }
   * ```
   */
  bindings?: Record<string, unknown>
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
 * Operation served over HTTP. `method` and `path` are guaranteed.
 *
 * @example
 * ```ts
 * const operation: HttpOperationNode = {
 *   kind: 'Operation',
 *   operationId: 'listPets',
 *   protocol: 'http',
 *   method: 'GET',
 *   path: '/pets',
 *   tags: [],
 *   parameters: [],
 *   responses: [],
 * }
 * ```
 */
export type HttpOperationNode = OperationNodeBase & {
  /**
   * Transport the operation belongs to.
   */
  protocol?: 'http'
  /**
   * An operation with a `path` is one the consumer sends. A received one has no `path`.
   */
  direction?: 'send'
  /**
   * HTTP method like `'GET'`.
   */
  method: HttpMethod
  /**
   * Path string, for example `/pets/{petId}`, with `{param}` notation preserved.
   */
  path: string
}

/**
 * HTTP request the API sends to the consumer, such as an OpenAPI webhook or callback. `method` is guaranteed,
 * and there is no `path`: the consumer chooses where to receive it.
 *
 * @example
 * ```ts
 * const webhook: HttpReceivedOperationNode = {
 *   kind: 'Operation',
 *   direction: 'receive',
 *   operationId: 'post_newPet',
 *   name: 'newPet',
 *   protocol: 'http',
 *   method: 'POST',
 *   tags: [],
 *   parameters: [],
 *   responses: [],
 * }
 * ```
 */
export type HttpReceivedOperationNode = OperationNodeBase & {
  protocol?: 'http'
  direction: 'receive'
  /**
   * HTTP method the API sends the request with, like `'POST'`.
   */
  method: HttpMethod
  path?: never
}

/**
 * Operation for a non-HTTP transport. HTTP-only fields are forbidden.
 */
export type GenericOperationNode = OperationNodeBase & {
  /**
   * The transport of an operation that is not HTTP, such as `'kafka'` for a topic or `'grpc'` for an RPC method.
   * Absent when the source names none.
   */
  protocol?: OperationProtocol
  method?: never
  path?: never
}

/**
 * AST node representing one API operation.
 *
 * An {@link HttpOperationNode} guarantees `method` and `path`, an {@link HttpReceivedOperationNode} guarantees
 * `method` only, and a {@link GenericOperationNode} omits both. Narrow with `ast.http.isOperation(node)` before
 * reading `path`. `node.protocol === 'http'` guarantees `method` only, since a received HTTP operation has no `path`.
 */
export type OperationNode = HttpOperationNode | HttpReceivedOperationNode | GenericOperationNode

/**
 * An {@link OperationNode} the API starts: a webhook, a callback, or a message the consumer receives.
 * It sits in `InputNode.operations` after the sent ones. Check `direction` before building a request from an operation.
 */
export type ReceivedOperationNode = OperationNode & { direction: 'receive' }

/**
 * A received operation that an operation defines as a callback.
 */
export type CallbackNode = ReceivedOperationNode & { callback: NonNullable<OperationNode['callback']> }

export type OperationInput = {
  operationId: string
  method?: HttpOperationNode['method']
  path?: HttpOperationNode['path']
  direction?: OperationDirection
  requestBody?: Omit<RequestBodyNode, 'kind'>
  [key: string]: unknown
}

/**
 * Creates an `OperationNode` with default empty arrays for `tags`, `parameters`, and `responses`.
 * HTTP operations (those with `method` and `path`, or a received one with `method`) are tagged with
 * `protocol: 'http'`, and the request body is normalized into a `RequestBodyNode`.
 *
 * @example
 * ```ts
 * const operation = createOperation({ operationId: 'getPetById', method: 'GET', path: '/pet/{petId}' })
 * // tags, parameters, and responses are []
 * ```
 */
export function createOperation(
  props: Pick<HttpOperationNode, 'operationId' | 'method' | 'path'> &
    Partial<Omit<HttpOperationNode, 'kind' | 'operationId' | 'method' | 'path' | 'requestBody'>> & {
      requestBody?: Omit<RequestBodyNode, 'kind'>
    },
): HttpOperationNode
export function createOperation(
  props: Pick<HttpReceivedOperationNode, 'operationId' | 'method' | 'direction'> &
    Partial<Omit<HttpReceivedOperationNode, 'kind' | 'operationId' | 'method' | 'direction' | 'requestBody'>> & {
      requestBody?: Omit<RequestBodyNode, 'kind'>
    },
): HttpReceivedOperationNode
export function createOperation(
  props: Pick<GenericOperationNode, 'operationId'> & { direction: 'receive' } & Partial<Omit<GenericOperationNode, 'kind' | 'operationId' | 'requestBody'>> & {
      requestBody?: Omit<RequestBodyNode, 'kind'>
    },
): GenericOperationNode & { direction: 'receive' }
export function createOperation(
  props: Pick<GenericOperationNode, 'operationId'> &
    Partial<Omit<GenericOperationNode, 'kind' | 'operationId' | 'requestBody'>> & {
      requestBody?: Omit<RequestBodyNode, 'kind'>
    },
): GenericOperationNode
export function createOperation(props: OperationInput): OperationNode {
  const { requestBody, ...rest } = props
  const isHttp = rest.method !== undefined && (rest.path !== undefined || rest.direction === 'receive')

  const node = {
    tags: [],
    parameters: [],
    responses: [],
    ...rest,
    kind: nodeKinds.operation,
    ...(isHttp ? { protocol: 'http' as const } : {}),
    requestBody: requestBody ? createRequestBody(requestBody) : undefined,
  }

  return node as OperationNode
}

/**
 * The operations a plugin keeps, as one node. A template with `kind: 'Operations'` gets it once, after every operation.
 */
export type OperationsNode = BaseNode & {
  kind: 'Operations'
  operations: Array<OperationNode>
}

/**
 * Creates an `OperationsNode` for a list of operations.
 *
 * @example
 * ```ts
 * const node = createOperations({ operations: [listPets, getPetById] })
 * // { kind: 'Operations', operations: [...] }
 * ```
 */
export function createOperations({ operations }: { operations: Array<OperationNode> }): OperationsNode {
  return { kind: nodeKinds.operations, operations }
}
