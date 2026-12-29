import type { FileNode } from '@kubb/ast'
import { createFilePrinter, FilePrinter, type ImportExtension, type Parser, print, type TsNode } from '@kubb/core'

/**
 * Options accepted by `parserTs` and `parserTsx`.
 *
 * @deprecated Use `output.extension` in `defineConfig`. Removed in Kubb v6.
 */
export type ParserTsOptions = {
  /**
   * Extension written on relative `import` and `export` specifiers, per generated file extension. Kubb reads it as
   * `output.extension` when the config does not set one.
   *
   * @example
   * ```ts
   * parserTs({ extension: { '.ts': '.js' } }) // import './api.js' instead of './api'
   * ```
   */
  extension?: ImportExtension
}

/**
 * A parser that `parserTs` or `parserTsx` returns.
 *
 * @deprecated Kubb prints TypeScript and TSX itself. Removed in Kubb v6.
 */
export type ParserTs = Required<Pick<Parser, 'name' | 'kind' | 'match' | 'parse'>> & {
  options: ParserTsOptions
  /**
   * Prints TypeScript compiler nodes and strings as source text.
   */
  print(...elements: Array<string | TsNode>): string
}

export type { TsNode }

function createParser(name: string, match: (file: FileNode) => boolean): (options?: ParserTsOptions) => ParserTs {
  return (options = {}) => {
    const printer = createFilePrinter(options)

    return { name, kind: 'parser', options, match, parse: (file) => printer.print(file), print }
  }
}

/**
 * Prints `.ts` and `.js` files.
 *
 * @deprecated Kubb prints TypeScript itself. Remove `parsers` from `defineConfig` and move `extension` to
 * `output.extension`. In tests, use `createFilePrinter().print(file)` from `@kubb/core`. Removed in Kubb v6.
 */
export const parserTs = createParser('typescript', FilePrinter.isTs)

/**
 * Prints `.tsx` and `.jsx` files.
 *
 * @deprecated Kubb prints TSX itself. Remove `parsers` from `defineConfig` and move `extension` to
 * `output.extension`. Removed in Kubb v6.
 */
export const parserTsx = createParser('tsx', FilePrinter.isTsx)
