import { dirname, isAbsolute } from 'node:path'
import process from 'node:process'
import { BoundedMap, memo, relativePath } from '@internals/utils'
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

/**
 * Relative specifiers by `root`, then `path`. `createFile` sorts a file's imports again on every
 * merge, and the path math dominated that sort on large specs. Two levels keep the existing strings
 * as keys, so lookups reuse their hashes instead of hashing a new joined key each time.
 */
const specifierCache = new BoundedMap<string, Map<string, string>>(10_000)

/**
 * Module specifier that imports `filePath` from the file at `root`: POSIX, relative to that file's directory, `./`-prefixed unless it climbs with `../`.
 *
 * @example
 * ```ts
 * getRelativePath('/root/src/models/pet.ts', '/root/lib/client.ts') // '../../lib/client.ts'
 * ```
 */
export function getRelativePath(root: string, filePath: string): string {
  // A relative input resolves against the working directory, so that directory is part of its key.
  const rootKey = isAbsolute(root) && isAbsolute(filePath) ? root : `${process.cwd()}\u0000${root}`
  const byPath = memo(specifierCache, rootKey, () => new Map<string, string>())
  return memo(byPath, filePath, () => {
    const specifierPath = relativePath(dirname(root), filePath).replaceAll('\\', '/')
    return specifierPath.startsWith('../') ? specifierPath : `./${specifierPath}`
  })
}
