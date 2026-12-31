import { nodeKinds } from '../nodes/node-kinds.ts'
import type { NodeKind } from '../nodes/base.ts'
import type { CodeNode } from '../nodes/code.ts'

const CODE_NODE_TEXT_FIELDS: Partial<Record<NodeKind, ReadonlyArray<string>>> = {
  Text: ['value'],
  Jsx: ['value'],
  Function: ['params', 'generics', 'returnType'],
  ArrowFunction: ['params', 'generics', 'returnType'],
  Const: ['type'],
}

function collectFields(node: CodeNode, collected: Array<string>): void {
  const record = node as unknown as Record<string, unknown>
  for (const field of CODE_NODE_TEXT_FIELDS[node.kind] ?? []) {
    const value = record[field]
    if (Array.isArray(value)) collected.push(value.join(', '))
    if (typeof value === 'string' && value) collected.push(value)
  }
}

// One flat pass into `collected`: this runs over every code node during file assembly, so it builds no array per node.
function collectText(nodes: Array<CodeNode>, collected: Array<string>): void {
  for (const node of nodes) {
    if (node.kind === nodeKinds.break) continue
    collectFields(node, collected)

    if (!('nodes' in node) || !node.nodes?.length) continue
    const start = collected.length
    collectText(node.nodes, collected)
    // Nested nodes whose whole text is empty add no line.
    if (collected.length === start + 1 && collected[start] === '') collected.pop()
  }
}

/**
 * Extracts all string content from a `CodeNode` tree recursively.
 * Collects the text fields and nested node content, to build the source string for import filtering.
 */
export function getNodeText(nodes: Array<CodeNode> | undefined): string {
  if (!nodes?.length) return ''

  const collected: Array<string> = []
  collectText(nodes, collected)

  return collected.join('\n')
}
