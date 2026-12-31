import { ast } from '@kubb/ast'
import { printExport, printImport, printSource, resolveOutputPath, splitModuleDeclarations } from './module-declarations.ts'

/**
 * Maps a generated file's extension to the extension written on its relative `import` and `export` specifiers. `''` drops
 * it, and so does a file whose extension has no key.
 */
export type ImportExtension = Record<ast.FileNode['extname'], ast.FileNode['extname'] | ''>

export type FilePrinterOptions = {
  /**
   * The extension written on relative specifiers, by the extension of the file that holds them.
   *
   * @default { '.ts': '' }
   */
  extension?: ImportExtension | undefined
}

/**
 * Prints TypeScript and TSX files. Build one with {@link createFilePrinter}.
 *
 * @example
 * ```ts
 * const printer = createFilePrinter({ extension: { '.ts': '.js' } })
 * if (printer.isPrintable(file)) printer.print(file)
 * ```
 */
export class FilePrinter {
  readonly #extension: ImportExtension

  constructor({ extension = { '.ts': '' } }: FilePrinterOptions = {}) {
    this.#extension = extension
  }

  /** `.ts` and `.js` files print as TypeScript. */
  static isTs(file: Pick<ast.FileNode, 'extname'>): boolean {
    return file.extname === '.ts' || file.extname === '.js'
  }

  /** `.tsx` and `.jsx` files print as TSX. */
  static isTsx(file: Pick<ast.FileNode, 'extname'>): boolean {
    return file.extname === '.tsx' || file.extname === '.jsx'
  }

  /** Kubb prints `.ts`, `.js`, `.tsx` and `.jsx` files. Any other file is written as its sources, joined. */
  isPrintable(file: Pick<ast.FileNode, 'extname'>): boolean {
    return FilePrinter.isTs(file) || FilePrinter.isTsx(file)
  }

  /**
   * Prints a TypeScript or TSX file: banner, imports and exports, sources, then footer. Relative specifiers get the extension
   * `extension` maps the file's own extension to.
   */
  print(file: ast.FileNode): string {
    const extname = this.#extension[file.extname] || undefined

    const source = file.sources
      .map((item) => printSource(item))
      .filter(Boolean)
      .map((text) => text.trimEnd())
      .join('\n\n')

    const importLines = file.imports.map((item) =>
      printImport({
        names: ast.file.getNames(item),
        path: resolveOutputPath(item.root ? ast.file.getRelativePath(item.root, item.path) : item.path, extname, Boolean(item.root)),
      }),
    )

    const exportLines = file.exports.map((item) =>
      printExport({ names: ast.file.getNames(item), path: resolveOutputPath(item.path, extname, item.path.startsWith('.')) }),
    )

    const importExportBlock = [...importLines, ...exportLines].join('\n')

    return [file.banner, importExportBlock, source, file.footer]
      .filter((segment): segment is string => Boolean(segment))
      .map((segment) => segment.trimEnd())
      .join('\n\n')
  }

  /**
   * Prints the content of a `copy` template into `file`. Its imports and exports are lifted out first, so their extensions
   * are rewritten like any other.
   */
  copy(file: ast.FileNode, source: string): string {
    const { header, imports, exports, body } = splitModuleDeclarations(source, file.path)

    return this.print(
      ast.factory.createFile({
        ...file,
        banner: [header, file.banner].filter(Boolean).join('\n') || undefined,
        imports: [...file.imports, ...imports],
        exports: [...file.exports, ...exports],
        sources: [ast.factory.createSource({ nodes: [ast.factory.createText(body)] })],
      }),
    )
  }
}

/**
 * Creates a {@link FilePrinter}.
 *
 * @example
 * ```ts
 * createFilePrinter().print(file)
 * ```
 */
export function createFilePrinter(options?: FilePrinterOptions): FilePrinter {
  return new FilePrinter(options)
}
