import path from 'node:path'

export type RootPatternOptions = {
  root: string
  /**
   * The path functions to read `root` with, such as `path.win32` for a Windows root.
   *
   * @default path
   */
  pathApi?: Pick<typeof path, 'parse' | 'sep'>
}

/**
 * The pattern that finds the project root in a text, or `undefined` for a filesystem root, which would match every
 * separator. The root matches only as a whole path, so `/srv/app` leaves `/srv/application` and `/home/srv/app` alone.
 * A Windows root also matches with forward slashes and in another letter case, as tools print it. The capture group
 * holds the separator after the root, if there is one.
 */
export function createRootPattern({ root, pathApi = path }: RootPatternOptions): RegExp | undefined {
  if (pathApi.parse(root).root === root) return undefined

  const windows = pathApi.sep === '\\'
  const escaped = root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const source = windows ? escaped.replaceAll('\\\\', '[\\\\/]') : escaped

  // A dot after the root only blocks the match before a name, so the period that ends a sentence does not.
  return new RegExp(`(?<![\\w.-])${source}(?:([\\\\/])|(?![\\w-]|\\.\\w))`, windows ? 'gi' : 'g')
}
