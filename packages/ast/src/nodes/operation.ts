import { nodeKinds } from '../constants.ts'
import { createRequestBody } from '../generated/factories.ts'
import type { GenericOperationNode, HttpOperationNode, OperationNode, RequestBodyNode } from '../generated/nodes.ts'

export { createOperations } from '../generated/factories.ts'
export type { GenericOperationNode, HttpMethod, HttpOperationNode, OperationNode, OperationNodeBase, OperationsNode } from '../generated/nodes.ts'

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
