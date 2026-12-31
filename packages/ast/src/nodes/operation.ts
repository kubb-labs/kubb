import { nodeKinds } from './node-kinds.ts'
import type { BaseNode, Loose } from './base.ts'
import type { AuthRequirement, ExternalDocs, InputServer } from './input.ts'
import type { ParameterNode } from './parameter.ts'
import { createRequestBody, type RequestBodyNode } from './request-body.ts'
import type { ResponseNode } from './response.ts'

/**
 * HTTP method an operation responds to. `QUERY` is the safe, idempotent method with a request body
 * from RFC 10008, declared with the `query` field of an OpenAPI 3.2 path item. Any other name is a
 * method the source declares outside this fixed set, in the capitalization it is sent with.
 */
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS' | 'TRACE' | 'QUERY' | (string & {})

/**
 * Fields of an operation that say nothing about its transport.
 */
type OperationNodeBase = BaseNode & {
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
  summary?: string | undefined
  /**
   * Full operation description.
   */
  description?: string | undefined
  /**
   * Marks the operation as deprecated.
   */
  deprecated?: boolean | undefined
  externalDocs?: ExternalDocs | undefined
  /**
   * Query, path, header, and cookie parameters for the operation.
   */
  parameters: Array<ParameterNode>
  /**
   * Request body for the operation.
   */
  requestBody?: RequestBodyNode | undefined
  /**
   * Operation responses.
   */
  responses: Array<ResponseNode>
  /**
   * Vendor extensions (`x-*` keys) from the source operation, copied as-is. Absent when the source has none.
   */
  extensions?: Record<string, unknown> | undefined
  /** The operation's own `servers`, else its path item's, such as an upload host. Absent when neither declares any. */
  servers?: Array<InputServer> | undefined
  /**
   * Ways to authenticate, from the operation or else the document. Any one entry is enough. `[]` means no auth.
   */
  auth?: Array<AuthRequirement> | undefined
}

/**
 * AST node representing one API operation, served over HTTP.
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
  protocol?: 'http' | undefined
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
 * The operations of an input. Every one is an {@link HttpOperationNode}.
 */
export type OperationNode = HttpOperationNode

/**
 * Creates an `OperationNode` with default empty arrays for `tags`, `parameters`, and `responses`, and `protocol: 'http'`.
 * The request body is normalized into a `RequestBodyNode`.
 *
 * @example
 * ```ts
 * const operation = createOperation({ operationId: 'getPetById', method: 'GET', path: '/pet/{petId}' })
 * // tags, parameters, and responses are []
 * ```
 */
export function createOperation({
  requestBody,
  ...props
}: Pick<OperationNode, 'operationId' | 'method' | 'path'> &
  Loose<Omit<OperationNode, 'kind' | 'operationId' | 'method' | 'path' | 'requestBody'>> & {
    requestBody?: Omit<RequestBodyNode, 'kind'> | undefined
  }): OperationNode {
  return {
    ...props,
    tags: props.tags ?? [],
    parameters: props.parameters ?? [],
    responses: props.responses ?? [],
    kind: nodeKinds.operation,
    protocol: 'http',
    requestBody: requestBody ? createRequestBody(requestBody) : undefined,
  }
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

/**
 * Whether an operation has a `method` and a `path`. Every operation does, so only a plugin that also supports Kubb v5 needs this check.
 */
export function isHttpOperationNode(node: OperationNode): node is HttpOperationNode {
  return node.protocol === 'http' || (node.method !== undefined && node.path !== undefined)
}
