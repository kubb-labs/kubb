import type { OperationNode, ParameterNode } from '@kubb/ast'
import { defineResolver } from '@kubb/core'
import { operationKey } from './operation-key.ts'

/**
 * Names an operation's parameters (`param.*`) through the plugin's top-level `name`.
 *
 * @example
 * ```ts
 * type ResolverExample = Resolver & typeof resolverOperationParams
 *
 * const resolver = createResolver<PluginType<'plugin-example', object, object, ResolverExample>>({
 *   pluginName: 'plugin-example',
 *   name: casing.pascal,
 *   ...resolverOperationParams,
 * })
 * resolver.param.query(node) // 'ListPetsQuery'
 * ```
 */
export const resolverOperationParams: {
  readonly param: {
    name(node: OperationNode, param: ParameterNode): string
    path(node: OperationNode): string
    query(node: OperationNode): string
    headers(node: OperationNode): string
    cookies(node: OperationNode): string
  }
} = defineResolver({
  param: {
    name(node, param) {
      const name = this.name(`${node.operationId} ${param.in} ${param.name}`)
      return this.resolveName({ key: operationKey(node, 'param', 'name', param.in, param.name), name })
    },
    path(node) {
      const name = this.name(`${node.operationId} Path`)
      return this.resolveName({ key: operationKey(node, 'param', 'path'), name })
    },
    query(node) {
      const name = this.name(`${node.operationId} Query`)
      return this.resolveName({ key: operationKey(node, 'param', 'query'), name })
    },
    headers(node) {
      const name = this.name(`${node.operationId} Headers`)
      return this.resolveName({ key: operationKey(node, 'param', 'headers'), name })
    },
    cookies(node) {
      const name = this.name(`${node.operationId} Cookies`)
      return this.resolveName({ key: operationKey(node, 'param', 'cookies'), name })
    },
  },
})
