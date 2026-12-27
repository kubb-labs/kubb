import type { FileNode } from '@kubb/ast'
import { defineExtension } from '@kubb/core'
import { compatibility } from '../kubb-extension.json'
import { version } from '../package.json'
import { createInline } from './inlineFiles.ts'
import { parserTs, type ParserTsOptions } from './parserTs.ts'

const { print, find, copy } = parserTs()

function match(file: FileNode): boolean {
  return file.extname === '.tsx' || file.extname === '.jsx'
}

/**
 * Kubb parser for `.tsx` and `.jsx` files. Delegates to `parserTs`, since JSX
 * prints as text the same way, so it shares the same `extension` option.
 *
 * Add to the `parsers` array on `defineConfig` when generating components for
 * React (or any framework that emits JSX).
 *
 * @example
 * ```ts
 * import { defineConfig } from 'kubb'
 * import { adapterOas } from '@kubb/adapter-oas'
 * import { parserTsx } from '@kubb/parser-ts'
 *
 * export default defineConfig({
 *   input: './petStore.yaml',
 *   output: { path: './src/gen' },
 *   adapter: adapterOas(),
 *   parsers: [parserTsx()],
 *   plugins: [],
 * })
 * ```
 */
export const parserTsx = defineExtension({
  kind: 'parser',
  meta: { name: 'tsx', version, compatibility, issues: 'https://github.com/kubb-labs/kubb/issues' },
  setup: (options: ParserTsOptions) => parserTs(options),
  match,
  print,
  inline: createInline({ lang: 'tsx', match }),
  parse: (file, { options: parser }) => parser.parse(file),
  find,
  copy,
})
