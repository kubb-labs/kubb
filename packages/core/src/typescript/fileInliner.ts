import type { FileNode } from '@kubb/ast'
import { createDefinitions } from './definitions.ts'
import { createFileRewriter } from './fileRewriter.ts'
import { FilePrinter } from './filePrinter.ts'
import type { Lang } from './inline.ts'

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
  targets?: ReadonlyArray<InlineTarget>
}

const DEFAULT_TARGETS: ReadonlyArray<InlineTarget> = [
  { lang: 'ts', match: FilePrinter.isTs },
  { lang: 'tsx', match: FilePrinter.isTsx },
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
export class FileInliner {
  readonly #targets: ReadonlyArray<InlineTarget>

  constructor({ targets = DEFAULT_TARGETS }: FileInlinerOptions = {}) {
    this.#targets = targets
  }

  /** A file of only deprecated per-source `inline` counts as inline too. */
  static isInline(file: FileNode): boolean {
    return !!file.inline || (file.sources.length > 0 && file.sources.every((source) => source.inline))
  }

  /** Rewrites every file that imports from a virtual file, and returns the files it rewrote. */
  inline(files: ReadonlyArray<FileNode>): InlineResult {
    const virtual = new Map(files.filter(FileInliner.isInline).map((file) => [file.path, file]))
    const result: InlineResult = { files: [], virtualPaths: [...virtual.keys()], problems: [] }

    // No target reads this file, so what it imports from a virtual file would be left unresolved once that file is dropped.
    for (const file of files) {
      if (this.#targets.some(({ match }) => match(file)) || virtual.has(file.path) || !file.imports.some((imp) => virtual.has(imp.path))) continue
      result.problems.push({ path: file.path, message: `"${file.extname}" files cannot hold inline sources. Kubb inlines .ts, .js, .tsx and .jsx files.` })
    }

    for (const { lang, match } of this.#targets) {
      // Shared by every file of the language, so each virtual body is read once per run.
      const definitions = createDefinitions({ virtual, lang })

      for (const file of files) {
        if (!match(file) || virtual.has(file.path) || !file.imports.some((imp) => virtual.has(imp.path))) continue

        const rewritten = createFileRewriter({ file, definitions }).rewrite()
        result.files.push(rewritten.file)
        result.problems.push(...rewritten.problems)
      }
    }

    return result
  }
}

/**
 * Creates a {@link FileInliner}.
 */
export function createFileInliner(options?: FileInlinerOptions): FileInliner {
  return new FileInliner(options)
}
