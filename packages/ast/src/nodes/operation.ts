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
   * HTTP method like `'GET'`.
   */
  method: HttpMethod
  /**
   * Path string, for example `/pets/{petId}`, with `{param}` notation preserved.
   */
  path: string
}

/**
 * Operation for a non-HTTP transport. HTTP-only fields are forbidden.
 *
 * @deprecated Give every operation a `method` and a `path`, as in {@link HttpOperationNode}. Removed in Kubb v6.
 */
export type GenericOperationNode = OperationNodeBase & {
  protocol?: never
  method?: never
  path?: never
}

/**
 * AST node representing one API operation.
 *
 * Discriminated on `protocol`: an {@link HttpOperationNode} (`protocol: 'http'`) guarantees
 * `method` and `path`, while a {@link GenericOperationNode} omits them. Narrow with
 * `ast.http.isOperation(node)` or `node.protocol === 'http'` before reading `method`/`path`.
 */
export type OperationNode = HttpOperationNode | GenericOperationNode

export type OperationInput = {
  operationId: string
  method?: HttpOperationNode['method']
  path?: HttpOperationNode['path']
  requestBody?: Omit<RequestBodyNode, 'kind'>
  [key: string]: unknown
}

/**
 * Creates an `OperationNode` with default empty arrays for `tags`, `parameters`, and `responses`.
 * HTTP operations (those carrying both `method` and `path`) are tagged with `protocol: 'http'`,
 * and the request body is normalized into a `RequestBodyNode`.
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
/**
 * @deprecated Pass `method` and `path`. Removed in Kubb v6.
 */
export function createOperation(
  props: Pick<GenericOperationNode, 'operationId'> &
    Partial<Omit<GenericOperationNode, 'kind' | 'operationId' | 'requestBody'>> & {
      requestBody?: Omit<RequestBodyNode, 'kind'>
    },
): GenericOperationNode
export function createOperation(props: OperationInput): OperationNode {
  const { requestBody, ...rest } = props
  const isHttp = rest.method !== undefined && rest.path !== undefined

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
