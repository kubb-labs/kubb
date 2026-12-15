import path from 'node:path'
import { structuredPatch } from 'diff'
import type { GenerationStore, SourceFiles } from './generations.ts'
import type { DiffHunk, FileDiff, GenerateResult } from './protocol.ts'

/** The most files a run's diff holds. */
export const MAX_DIFF_FILES = 20
/** The most hunk lines a run's diff holds, across all its files. */
export const MAX_DIFF_LINES = 400
const MAX_FILE_LINES = 200_000
const MAX_FILE_BYTES = 32 * 1024 * 1024

/** A modified file: its text in the earlier set and in this run. */
export type FilePair = { path: string; before: string; after: string }

const tooLarge = (content: string) => Buffer.byteLength(content) > MAX_FILE_BYTES || content.split('\n').length > MAX_FILE_LINES

const countLines = (hunks: Array<{ lines: Array<string> }>, sign: '+' | '-') =>
  hunks.reduce((sum, hunk) => sum + hunk.lines.filter((line) => line.startsWith(sign)).length, 0)

/**
 * The diff of each pair in order, within {@link MAX_DIFF_LINES} hunk lines in all. The hunk that reaches the budget is
 * cut short but keeps its header numbers, and the files after it are left out. A file over 200,000 lines or 32 MB on
 * either side, or whose diff times out, is skipped.
 */
export function diffFiles(pairs: Array<FilePair>): Array<FileDiff> {
  const diffs: Array<FileDiff> = []
  let budget = MAX_DIFF_LINES
  for (const { path, before, after } of pairs) {
    if (budget === 0) break
    if (tooLarge(before) || tooLarge(after)) continue
    const patch = structuredPatch('', '', before, after, undefined, undefined, { context: 3, timeout: 1000 })
    if (!patch) continue

    const hunks: Array<DiffHunk> = []
    for (const [index, { oldStart, oldLines, newStart, newLines, lines }] of patch.hunks.entries()) {
      if (budget === 0) break
      const kept = lines.slice(0, budget)
      budget -= kept.length
      hunks.push({ index, oldStart, oldLines, newStart, newLines, lines: kept })
    }
    diffs.push({ path, additions: countLines(patch.hunks, '+'), deletions: countLines(patch.hunks, '-'), hunks })
  }
  return diffs
}

/**
 * The diff of the files a run modified against the latest output set `generations` kept with content. Call it before
 * the run is added to the store. Added and deleted files are left out, and the first {@link MAX_DIFF_FILES} by path
 * are diffed. `undefined` when no earlier set kept its content, or when the latest set is this run's own: a reused run id
 * means `keep` already replaced the base, so the diff would compare the run with itself.
 */
export async function diffWithKept({
  runId,
  generations,
  files,
  hashes,
}: {
  /** The id of the run being diffed. */
  runId: string
  generations: GenerationStore
  files: SourceFiles
  /** The content hash of each file of the run, as `GenerationStore.keep` returns them. */
  hashes: Record<string, string>
}): Promise<GenerateResult['diff']> {
  const base = await generations.latest()
  if (!base || base.runId === runId) return undefined

  const modified = Object.keys(hashes)
    .filter((relative) => base.output.hashes[relative] !== undefined && base.output.hashes[relative] !== hashes[relative])
    .sort()
    .slice(0, MAX_DIFF_FILES)
  const { files: before } = await generations.read({ generation: base, paths: modified })
  const pairs = await Promise.all(
    modified.map(async (relative) => {
      const after = await files.storage.readItem(path.resolve(files.root, relative))
      const previous = before[relative]
      return previous === undefined || after === null ? [] : [{ path: relative, before: previous, after }]
    }),
  )
  return { base: { run: { id: base.runId } }, files: diffFiles(pairs.flat()) }
}
