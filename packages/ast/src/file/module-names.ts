import type { ExportNode, ImportNode, ModuleName, SourceNode, Space } from '../nodes/file.ts'

/**
 * Returns the names an import or export brings across.
 */
export function getNames(node: ImportNode | ExportNode): Array<ModuleName> {
  return node.names
}

/**
 * Returns `true` when a source is an exported declaration.
 */
export function isExported(source: Pick<SourceNode, 'export'>): boolean {
  return !!source.export
}

/**
 * Returns the `space` of a source. When unset, a source whose first node is a `Type` is a type.
 */
export function getSpace(source: SourceNode): Space {
  return source.space ?? (source.nodes?.[0]?.kind === 'Type' ? 'type' : 'value')
}
