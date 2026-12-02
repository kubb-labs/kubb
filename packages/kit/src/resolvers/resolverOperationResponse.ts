import type { OperationNode, StatusCode } from '@kubb/ast'
import { defineResolver } from '../resolver/resolver.ts'
import { operationKey } from './operationKey.ts'

/** Picks the name of one variant of a response or request body, such as `'json'` for one of several content types. */
export type ResponseNameOptions = {
  /** The variant's name. It is added to the declaration's name and to its `resolveName` key. */
  variant?: string
}

/** Names an operation's responses (`response.*`) through the plugin's top-level `name`. */
export const resolverOperationResponse = defineResolver({
  response: {
    status(node: OperationNode, statusCode: StatusCode, { variant }: ResponseNameOptions = {}): string {
      if (variant === undefined) {
        const name = this.name(`${node.operationId} Status ${statusCode}`)
        return this.resolveName({ key: operationKey(node, 'response', 'status', statusCode), name })
      }
      const name = this.name(`${node.operationId} Status ${statusCode} ${variant}`)
      return this.resolveName({ key: operationKey(node, 'response', 'status', statusCode, 'variant', variant), name })
    },
    headers(node: OperationNode, statusCode: StatusCode): string {
      const name = this.name(`${node.operationId} Status ${statusCode} Headers`)
      return this.resolveName({ key: operationKey(node, 'response', 'headers', statusCode), name })
    },
    body(node: OperationNode, { variant }: ResponseNameOptions = {}): string {
      if (variant === undefined) {
        const name = this.name(`${node.operationId} Body`)
        return this.resolveName({ key: operationKey(node, 'response', 'body'), name })
      }
      const name = this.name(`${node.operationId} Body ${variant}`)
      return this.resolveName({ key: operationKey(node, 'response', 'body', 'variant', variant), name })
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
