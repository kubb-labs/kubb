import type { OperationNode, WebhookNode } from '@kubb/ast'

/** The `resolveName` key for a declaration an operation or webhook owns; it starts from the `pointer` macros keep. */
export function operationKey(node: OperationNode | WebhookNode, ...scope: Array<string | number>): Array<string | undefined> {
  const source = node.pointer ? [node.pointer] : node.kind === 'Operation' && node.method ? [node.method, node.path] : [node.operationId]
  return [node.kind === 'Webhook' ? 'webhook' : 'operation', ...source, ...scope.map(String)]
}
