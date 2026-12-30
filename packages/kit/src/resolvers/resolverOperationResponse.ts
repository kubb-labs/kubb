import type { OperationNode, StatusCode } from '@kubb/ast'
import { defineResolver } from '../resolver/resolver.ts'
import { operationKey } from './operationKey.ts'

/**
 * Names an operation's responses (`response.*`) through the plugin's top-level `name`.
 *
 * @example
 * ```ts
 * type ResolverExample = Resolver & typeof resolverOperationResponse
 *
 * const resolver = createResolver<PluginType<'plugin-example', object, object, ResolverExample>>({
 *   pluginName: 'plugin-example',
 *   name: casing.pascal,
 *   ...resolverOperationResponse,
 * })
 * resolver.response.status(node, '200') // 'ListPetsStatus200'
 * ```
 */
export const resolverOperationResponse = defineResolver({
  response: {
    status(node: OperationNode, statusCode: StatusCode): string {
      const name = this.name(`${node.operationId} Status ${statusCode}`)
      return this.resolveName({ key: operationKey(node, 'response', 'status', statusCode), name })
    },
    headers(node: OperationNode, statusCode: StatusCode): string {
      const name = this.name(`${node.operationId} Status ${statusCode} Headers`)
      return this.resolveName({ key: operationKey(node, 'response', 'headers', statusCode), name })
    },
    body(node: OperationNode): string {
      const name = this.name(`${node.operationId} Body`)
      return this.resolveName({ key: operationKey(node, 'response', 'body'), name })
    },
    responses(node: OperationNode): string {
      const name = this.name(`${node.operationId} Responses`)
      return this.resolveName({ key: operationKey(node, 'response', 'responses'), name })
    },
    response(node: OperationNode): string {
      const name = this.name(`${node.operationId} Response`)
      return this.resolveName({ key: operationKey(node, 'response', 'response'), name })
    },
  },
})
