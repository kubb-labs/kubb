import { relative, sep } from 'node:path'

// An empty, `.` or `..` segment, or a slash at the end.
const UNRESOLVED_SEGMENT = /\/\.{0,2}(?:\/|$)/

/**
 * Returns `true` for an absolute POSIX path that `path.resolve` returns as it is. Always `false` on Windows.
 */
export function isResolvedPath(path: string): boolean {
  return sep === '/' && path.startsWith('/') && !UNRESOLVED_SEGMENT.test(path)
}

/**
 * Returns what `path.relative` returns. `path.relative` resolves both paths on every call, and this skips that for paths
 * that are resolved already. A generation asks for several relative paths per file, so that adds up on a large spec.
 *
 * @example
 * `relativePath('/repo/src/models', '/repo/lib/client.ts') // '../../lib/client.ts'`
 */
export function relativePath(from: string, to: string): string {
  if (!isResolvedPath(from) || !isResolvedPath(to)) return relative(from, to)

  let parent = from
  let climb = ''
  while (parent !== to && !to.startsWith(`${parent}/`)) {
    parent = parent.slice(0, parent.lastIndexOf('/'))
    climb += '../'
  }

  // `to` is `from` itself or one of its parents, so nothing follows the last `..`.
  return parent === to ? climb.slice(0, -1) : `${climb}${to.slice(parent.length + 1)}`
}
