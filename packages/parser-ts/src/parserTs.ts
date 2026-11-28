import { ast } from '@kubb/ast'
import { defineExtension, type RenderedFile, type SourceSpan } from '@kubb/core'
import { compatibility } from '../kubb-extension.json'
import { version } from '../package.json'
import { createInline } from './inlineFiles.ts'
import { findDeclaredName, print, printExport, printImport, printSource, resolveOutputPath, splitModuleDeclarations, type TsNode } from './utils.ts'

const DEFAULT_EXTENSION: Record<ast.FileNode['extname'], ast.FileNode['extname'] | ''> = { '.ts': '' }

/**
 * Options accepted by `parserTs` and `parserTsx`.
 */
export type ParserTsOptions = {
  /**
   * Rewrite extensions on relative `import`/`export` statements. Each key is the extension of a
   * generated file, and its value is the extension written on the relative specifiers in that
   * file. `''` drops it, and so does a generated file whose extension has no key. Package
   * specifiers stay unchanged. Also applies to relative paths in `copy` templates.
   *
   * Use `{ '.ts': '.js' }` for ESM output compiled to JavaScript, or `{ '.ts': '.ts' }` to run the
   * `.ts` files directly in Node.js or compile them with `rewriteRelativeImportExtensions`.
   *
   * @default { '.ts': '' }
   * @example
   * ```ts
   * parserTs({ extension: { '.ts': '.js' } })         // import './api.js' instead of './api'
   * parserTs({ extension: { '.ts': '.ts' } })          // import './api.ts' instead of './api'
   * ```
   */
  extension?: Record<ast.FileNode['extname'], ast.FileNode['extname'] | ''>
}

/**
 * Prints `file` as TypeScript and records where each of its sources lands in the text.
 */
function render(file: ast.FileNode, extension: Record<ast.FileNode['extname'], ast.FileNode['extname'] | ''>): RenderedFile {
  const extname = extension[file.extname] || undefined

  // Each printed source with its offset inside the joined source block. Same steps as joining with
  // `filter(Boolean)`, `trimEnd()` and `'\n\n'`, so the text matches what `parse` always printed.
  const relative: Array<{ start: number; end: number } | null> = []
  let source = ''
  let first = true
  for (const item of file.sources) {
    const raw = printSource(item)
    if (!raw) {
      relative.push(null)
      continue
    }
    if (!first) source += '\n\n'
    first = false
    const text = raw.trimEnd()
    relative.push({ start: source.length, end: source.length + text.length })
    source += text
  }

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

  const segments = [file.banner, importExportBlock, source, file.footer]
  const parts: Array<string> = []
  // Where the source block starts in the text, or -1 when it printed nothing.
  let offset = -1
  let length = 0
  for (const [position, segment] of segments.entries()) {
    if (!segment) continue
    if (parts.length) length += 2
    if (position === 2) offset = length
    const trimmed = segment.trimEnd()
    parts.push(trimmed)
    length += trimmed.length
  }
  const text = parts.join('\n\n')

  const spans = relative.map((span, index): SourceSpan | null => {
    if (!span || offset < 0) return null
    const start = offset + span.start
    const end = Math.min(offset + span.end, text.length)
    const name = file.sources[index]?.name
    const at = name ? findDeclaredName(text.slice(start, end), name) : undefined
    return at === undefined ? { start, end } : { start, end, name: start + at }
  })

  return { text, spans }
}

/**
 * Default Kubb parser for `.ts` and `.js` files. Takes the universal AST
 * produced by an adapter and prints it as TypeScript source. Imports and exports
 * are rewritten based on each file's metadata and the `extension` option.
 *
 * Used automatically when no `parsers` option is set on `defineConfig`. Use
 * `parserTsx` instead for React projects that emit JSX.
 *
 * @example
 * ```ts
 * import { defineConfig } from 'kubb'
 * import { adapterOas } from '@kubb/adapter-oas'
 * import { parserTs } from '@kubb/parser-ts'
 *
 * export default defineConfig({
 *   input: './petStore.yaml',
 *   output: { path: './src/gen' },
 *   adapter: adapterOas(),
 *   parsers: [parserTs()],
 *   plugins: [],
 * })
 * ```
 */
export const parserTs = defineExtension<ParserTsOptions, object, string | TsNode>({
  kind: 'parser',
  meta: { name: 'typescript', version, compatibility, issues: 'https://github.com/kubb-labs/kubb/issues' },
  build({ extension = DEFAULT_EXTENSION }) {
    return {
      extNames: ['.ts', '.js'],
      print,
      inline: createInline({ lang: 'ts', extNames: ['.ts', '.js'] }),
      parse(file) {
        return render(file, extension).text
      },
      render(file) {
        return render(file, extension)
      },
      copy(file, source) {
        const { header, imports, exports, body } = splitModuleDeclarations(source, file.path)

        return {
          ...file,
          banner: [header, file.banner].filter(Boolean).join('\n') || undefined,
          imports: [...file.imports, ...imports],
          exports: [...file.exports, ...exports],
          sources: [ast.factory.createSource({ nodes: [ast.factory.createText(body)] })],
        }
      },
    }
  },
})
