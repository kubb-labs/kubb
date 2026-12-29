import type { FileNode } from '@kubb/ast'
import { createDefinitions } from './definitions.ts'
import { rewriteFile } from './fileRewriter.ts'
import type { Lang } from './inline.ts'

/**
 * What {@link inlineFiles} returns.
 */
export type InlineResult = {
  /**
   * Files that imported an inline name, rewritten to hold its definition.
   */
  files: Array<FileNode>
  /**
   * Paths of every virtual file of the run, which are not written.
   */
  virtualPaths: Array<string>
  /**
   * One message per name that could not be inlined.
   */
  problems: Array<{ path: string; message: string }>
}

export type InlineOptions = {
  lang: Lang
  // Only files that match are rewritten.
  match: (file: FileNode) => boolean
}

/**
 * Moves what a file imports from a virtual file (one marked `inline`, so it is never written) into that file. A value, and a
 * type used more than once, becomes one local, non-exported declaration. A type used once or a bare name is written in place.
 * The moved declarations' own imports move to the importing file.
 */
export function inlineFiles({ files, lang, match }: InlineOptions & { files: ReadonlyArray<FileNode> }): InlineResult {
  const virtual = new Map(files.filter(isInlineFile).map((file) => [file.path, file]))
  const result: InlineResult = { files: [], virtualPaths: [...virtual.keys()], problems: [] }
  // Shared by every file, so each virtual body is read once per run.
  const definitions = createDefinitions({ virtual, lang })

  for (const file of files) {
    if (!match(file) || virtual.has(file.path) || !file.imports.some((imp) => virtual.has(imp.path))) continue

    const inlined = rewriteFile({ file, definitions })
    result.files.push(inlined.file)
    result.problems.push(...inlined.problems)
  }

  return result
}

// A file of only deprecated per-source `inline` counts as inline too.
export function isInlineFile(file: FileNode): boolean {
  return !!file.inline || (file.sources.length > 0 && file.sources.every((source) => source.inline))
}
