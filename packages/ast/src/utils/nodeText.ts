import { nodeKinds } from '../constants.ts'
import type { NodeKind } from '../nodes/base.ts'
import type { CodeNode } from '../nodes/code.ts'

/**
 * What a string field of a code node holds. `inherit` takes the kind of the text around the node.
 */
export type CodeTextKind = 'inherit' | 'parameters' | 'typeParameters' | 'type'

/**
 * The string fields of each code node kind and what they hold. Text extraction and inlining both read
 * this table, so a new field added here is seen by both.
 */
export const codeTextFields: Partial<Record<NodeKind, Readonly<Record<string, CodeTextKind>>>> = {
  Text: { value: 'inherit' },
  Jsx: { value: 'inherit' },
  Function: { params: 'parameters', generics: 'typeParameters', returnType: 'type' },
  ArrowFunction: { params: 'parameters', generics: 'typeParameters', returnType: 'type' },
  Const: { type: 'type' },
}

export const CODE_NODE_TEXT_FIELDS: Partial<Record<NodeKind, ReadonlyArray<string>>> = Object.fromEntries(
  Object.entries(codeTextFields).map(([kind, fields]) => [kind, Object.keys(fields)]),
)

/**
 * Extracts all string content from a `CodeNode` tree recursively.
 * Collects the text fields and nested node content, to build the source string for import filtering.
 */
export function getNodeText(nodes: Array<CodeNode> | undefined): string {
  if (!nodes?.length) return ''

  // One flat pass: this runs over every code node during file assembly, so it skips `map().filter().join()` allocations.
  const collected: Array<string> = []

  for (const node of nodes) {
    // Backward-compat: compiled plugins may still pass bare strings at runtime
    if (typeof node === 'string') {
      if (node) collected.push(node as string)
      continue
    }
    if (node.kind === nodeKinds.break) continue

    const parts: Array<string> = []
    const record = node as unknown as Record<string, unknown>
    for (const field of CODE_NODE_TEXT_FIELDS[node.kind] ?? []) {
      const value = record[field]
      if (Array.isArray(value)) parts.push(value.join(', '))
      if (typeof value === 'string' && value) parts.push(value)
    }

    const nested = 'nodes' in node ? getNodeText(node.nodes) : ''
    if (nested) parts.push(nested)

    if (parts.length) collected.push(parts.join('\n'))
  }

  return collected.join('\n')
}
