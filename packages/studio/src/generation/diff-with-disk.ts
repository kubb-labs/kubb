import { resolve } from 'node:path'
import { inParallel, listAllFiles, matchesStored, readIfExists, relativeStoragePath, toPosixPath } from '@internals/utils'
import type { FileChange } from '../protocol.ts'

// What oxfmt, Prettier, and Biome add, drop, or swap: whitespace, quotes and their escapes, commas, semicolons, and the
// `|` and parentheses around a wrapped type.
const FORMATTING = /[\s'"`\\,;|()]/g

const withoutFormatting = (text: string) => text.replace(FORMATTING, '')

const splitLines = (text: string): Array<string> => (text ? text.split('\n') : [])

/** The lines `after` adds and deletes, counted as a multiset: cheap, and close enough for a summary. A moved line counts as neither. */
function countLineChanges({ before, after, toKey }: { before: string; after: string; toKey: (line: string) => string }) {
  const remaining = new Map<string, number>()
  for (const line of splitLines(before.trim()).map(toKey)) remaining.set(line, (remaining.get(line) ?? 0) + 1)
  const additions = splitLines(after.trim()).filter((line) => {
    const key = toKey(line)
    const count = remaining.get(key) ?? 0
    if (count === 0) return true
    remaining.set(key, count - 1)
    return false
  }).length
  const deletions = [...remaining.values()].reduce((sum, count) => sum + count, 0)

  return { additions, deletions }
}

export type DiffWithDiskOptions = {
  root: string
  /**
   * The folder `output.clean` empties. Its files that are not in `paths` count as deleted. Leave it out for a config
   * that does not clean.
   */
  cleanDir?: string | undefined
  /**
   * The generated files, absolute or relative to `root`.
   */
  paths: ReadonlySet<string>
  /**
   * Reads the generated text of one of `paths`, or `undefined` when it has none.
   */
  readGenerated: (path: string) => Promise<string | undefined> | string | undefined
  /**
   * Set to `true` when a formatter ran over the files on disk. A file that differs only in formatting then counts as
   * unchanged, and so does one where only a quote, comma, semicolon, `|`, or parenthesis changed.
   */
  ignoreFormatting?: boolean
}

/**
 * Compares the files a dry run generated with the files on disk, and counts the lines that differ. Each file is read
 * and dropped again, so only the changes stay in memory. The `path` of a change is relative to `root`, with forward slashes.
 *
 * @example
 * ```ts
 * const changes = await diffWithDisk({ root, paths, readGenerated: (path) => texts.get(path) })
 * ```
 */
export async function diffWithDisk({ root, cleanDir, paths, readGenerated, ignoreFormatting = false }: DiffWithDiskOptions): Promise<Array<FileChange>> {
  const changes: Array<FileChange> = []
  const toKey = ignoreFormatting ? withoutFormatting : (text: string) => text
  // On Windows some plugins record a path with `/` and others with `\`.
  const toFilePath = (path: string) => resolve(root, toPosixPath(path))
  const toRelative = (filePath: string) => relativeStoragePath({ root, filePath })

  await inParallel({
    items: [...paths],
    limit: 50,
    run: async (path) => {
      const generated = await readGenerated(path)
      if (generated === undefined) return
      const filePath = toFilePath(path)
      const stored = await readIfExists(filePath)
      if (stored === undefined) {
        changes.push({ path: toRelative(filePath), status: 'added', additions: splitLines(generated.trimEnd()).length, deletions: 0 })
        return
      }
      if (matchesStored({ stored: toKey(stored), source: toKey(generated) })) return
      changes.push({ path: toRelative(filePath), status: 'modified', ...countLineChanges({ before: stored, after: generated, toKey }) })
    },
  })

  if (cleanDir) {
    const generated = new Set([...paths].map(toFilePath))
    for (const name of await listAllFiles(cleanDir)) {
      const filePath = resolve(cleanDir, name)
      if (generated.has(filePath)) continue
      const stored = (await readIfExists(filePath)) ?? ''
      changes.push({ path: toRelative(filePath), status: 'deleted', additions: 0, deletions: splitLines(stored.trimEnd()).length })
    }
  }

  return changes.toSorted((a, b) => a.path.localeCompare(b.path))
}
