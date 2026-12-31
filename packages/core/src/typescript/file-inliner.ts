import type { FileNode } from '@kubb/ast'
import { createDefinitions } from './inline-definitions.ts'
import { createFileRewriter } from './file-rewriter.ts'
import { FilePrinter } from './file-printer.ts'
import type { Lang } from './identifiers.ts'

/**
 * What {@link FileInliner.inline} returns.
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

/**
 * One language the inliner reads, and the files it rewrites in that language.
 */
export type InlineTarget = {
  lang: Lang
  match: (file: FileNode) => boolean
}

export type FileInlinerOptions = {
  /**
   * @default TypeScript for `.ts` and `.js` files, TSX for `.tsx` and `.jsx` files.
   */
  targets?: ReadonlyArray<InlineTarget> | undefined
}

const DEFAULT_TARGETS: ReadonlyArray<InlineTarget> = [
  { lang: 'ts', match: (file) => FilePrinter.isTs(file) },
  { lang: 'tsx', match: (file) => FilePrinter.isTsx(file) },
]

/**
 * Moves what a file imports from a virtual file (one marked `inline`, so it is never written) into that file. A value, and a
 * type used more than once, becomes one local, non-exported declaration. A type used once or a bare name is written in place.
 * The moved declarations' own imports move to the importing file. Build one with {@link createFileInliner}.
 *
 * @example
 * ```ts
 * const { files, virtualPaths, problems } = createFileInliner().inline(fileManager.files)
 * ```
 */
class FileInliner {
  readonly #targets: ReadonlyArray<InlineTarget>

  constructor({ targets = DEFAULT_TARGETS }: FileInlinerOptions = {}) {
    this.#targets = targets
  }

  /** Rewrites every file that imports from a virtual file, and returns the files it rewrote. */
  inline(files: ReadonlyArray<FileNode>): InlineResult {
    const virtual = new Map(files.filter((file) => file.inline).map((file) => [file.path, file]))
    const result: InlineResult = { files: [], virtualPaths: [...virtual.keys()], problems: [] }
    const importers = files.filter((file) => !virtual.has(file.path) && file.imports.some((imp) => virtual.has(imp.path)))

    result.problems.push(...this.#unsupported(importers))
    for (const target of this.#targets) {
      const rewritten = this.#rewrite({ importers: importers.filter(target.match), virtual, lang: target.lang })
      result.files.push(...rewritten.files)
      result.problems.push(...rewritten.problems)
    }

    return result
  }

  // No target reads these files, so what they import from a virtual file would be left unresolved once it is dropped.
  #unsupported(importers: ReadonlyArray<FileNode>): InlineResult['problems'] {
    return importers
      .filter((file) => !this.#targets.some(({ match }) => match(file)))
      .map((file) => ({ path: file.path, message: `"${file.extname}" files cannot hold inline sources. Kubb inlines .ts, .js, .tsx and .jsx files.` }))
  }

  #rewrite({
    importers,
    virtual,
    lang,
  }: {
    importers: ReadonlyArray<FileNode>
    virtual: ReadonlyMap<string, FileNode>
    lang: Lang
  }): Omit<InlineResult, 'virtualPaths'> {
    // Shared by every file of the language, so each virtual body is read once per run.
    const definitions = createDefinitions({ virtual, lang })
    const rewritten = importers.map((file) => createFileRewriter({ file, definitions }).rewrite())

    return { files: rewritten.map(({ file }) => file), problems: rewritten.flatMap(({ problems }) => problems) }
  }
}

/**
 * Creates a {@link FileInliner}.
 */
export function createFileInliner(options?: FileInlinerOptions): { inline(files: ReadonlyArray<FileNode>): InlineResult } {
  return new FileInliner(options)
}
