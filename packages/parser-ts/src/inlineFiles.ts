import type { FileNode } from '@kubb/ast'
import type { InlineHook, InlineResult, Parser } from '@kubb/core'
import { createDefinitions } from './definitions.ts'
import { rewriteFile } from './fileRewriter.ts'
import type { Lang } from './inline.ts'

export type InlineOptions = {
  lang: Lang
  // Only files that match are rewritten.
  match: Parser['match']
}

/**
 * The parser's `inline` hook for `lang`.
 *
 * @example
 * ```ts
 * const inline = createInline({ lang: 'ts', match: (file) => file.extname === '.ts' })
 * inline(files) // { files, virtualPaths, problems }
 * ```
 */
export function createInline({ lang, match }: InlineOptions): InlineHook {
  return (files) => inlineFiles({ files, lang, match })
}

/**
 * Moves what a file imports from a virtual file (one marked `inline`, so it is never written) into that file. A value, and a
 * type used more than once, becomes one local, non-exported declaration. A type used once or a bare name is written in place.
 * The moved declarations' own imports move to the importing file.
 */
export function inlineFiles({ files, lang, match }: InlineOptions & { files: ReadonlyArray<FileNode> }): InlineResult {
  const virtual = new Map(files.filter((file) => file.inline).map((file) => [file.path, file]))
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
