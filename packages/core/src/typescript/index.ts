import { ast } from '@kubb/ast'
import { inlineFiles, type InlineResult } from './inlineFiles.ts'
import { printExport, printImport, printSource, resolveOutputPath, splitModuleDeclarations } from './utils.ts'

export type { InlineResult } from './inlineFiles.ts'
export { findDeclarations, print, type TsNode } from './utils.ts'

/**
 * Maps a generated file's extension to the extension written on its relative `import` and `export` specifiers. `''` drops
 * it, and so does a file whose extension has no key.
 */
export type ImportExtension = Record<ast.FileNode['extname'], ast.FileNode['extname'] | ''>

export const DEFAULT_IMPORT_EXTENSION: ImportExtension = { '.ts': '' }

/** `.ts` and `.js` files print as TypeScript. */
export function isTs(file: Pick<ast.FileNode, 'extname'>): boolean {
  return file.extname === '.ts' || file.extname === '.js'
}

/** `.tsx` and `.jsx` files print as TSX. */
export function isTsx(file: Pick<ast.FileNode, 'extname'>): boolean {
  return file.extname === '.tsx' || file.extname === '.jsx'
}

/** Kubb prints `.ts`, `.js`, `.tsx` and `.jsx` files. Any other file is written as its sources, joined. */
export function isPrintable(file: Pick<ast.FileNode, 'extname'>): boolean {
  return isTs(file) || isTsx(file)
}

/**
 * Prints a TypeScript or TSX file: banner, imports and exports, sources, then footer. Relative specifiers get the extension
 * `extension` maps the file's own extension to.
 */
export function printFile(file: ast.FileNode, { extension = DEFAULT_IMPORT_EXTENSION }: { extension?: ImportExtension } = {}): string {
  const extname = extension[file.extname] || undefined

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

  const parts = [file.banner, importExportBlock, source, file.footer].filter((segment): segment is string => Boolean(segment)).map((s) => s.trimEnd())

  return parts.join('\n\n')
}

/**
 * Turns the content of a `copy` template into a file node, with its imports and exports lifted out so `printFile` rewrites
 * their extensions.
 */
export function copyFile(file: ast.FileNode, source: string): ast.UserFileNode {
  const { header, imports, exports, body } = splitModuleDeclarations(source, file.path)

  return {
    ...file,
    banner: [header, file.banner].filter(Boolean).join('\n') || undefined,
    imports: [...file.imports, ...imports],
    exports: [...file.exports, ...exports],
    sources: [ast.factory.createSource({ nodes: [ast.factory.createText(body)] })],
  }
}

/**
 * Moves what TypeScript and TSX files import from virtual files into them, and returns the files it rewrote.
 */
export function inline(files: ReadonlyArray<ast.FileNode>): InlineResult {
  const ts = inlineFiles({ files, lang: 'ts', match: isTs })
  const tsx = inlineFiles({ files, lang: 'tsx', match: isTsx })

  return { files: [...ts.files, ...tsx.files], virtualPaths: ts.virtualPaths, problems: [...ts.problems, ...tsx.problems] }
}
