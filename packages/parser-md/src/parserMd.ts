import { toFrontmatter } from '@internals/utils'
import { stringify } from 'yaml'
import { ast } from '@kubb/ast'
import { defineExtension } from '@kubb/core'
import { compatibility } from '../kubb-extension.json'
import { version } from '../package.json'

/**
 * Metadata accepted by `parserMd`. Set `frontmatter` on a `<File meta={...}>` and
 * the parser prepends those keys as a YAML frontmatter envelope.
 */
export type MdMeta = {
  frontmatter?: Record<string, unknown> | null
}

/**
 * Kubb parser for `.md` and `.markdown` files. Joins source blocks as plain
 * markdown (separated by blank lines) and, when `file.meta.frontmatter` is set,
 * prepends a YAML frontmatter envelope.
 *
 * Runs by default next to `parserTs` and `parserTsx`. Add it to a custom
 * `parsers` array yourself, since a custom list replaces the default set.
 * `parserTs` keeps handling `.ts`/`.js` files, `parserMd` claims
 * `.md`/`.markdown`.
 *
 * @example
 * ```ts
 * import { defineConfig } from 'kubb'
 * import { adapterOas } from '@kubb/adapter-oas'
 * import { parserMd } from '@kubb/parser-md'
 * import { parserTs, parserTsx } from '@kubb/parser-ts'
 *
 * export default defineConfig({
 *   input: './petStore.yaml',
 *   output: { path: './src/gen' },
 *   adapter: adapterOas(),
 *   parsers: [parserTs(), parserTsx(), parserMd()],
 *   plugins: [],
 * })
 * ```
 */
function joinSections(parts: Array<string | undefined | null>): string {
  return parts
    .filter((part): part is string => Boolean(part))
    .map((part) => part.trimEnd())
    .join('\n\n')
}

export const parserMd = defineExtension({
  kind: 'parser',
  meta: { name: 'markdown', version, compatibility, issues: 'https://github.com/kubb-labs/kubb/issues' },
  build() {
    return {
      extNames: ['.md', '.markdown'],
      print: (...parts: Array<string>) => parts.filter(Boolean).join('\n\n'),
      parse(file) {
        const body = joinSections(file.sources.map((source) => ast.node.getText(source.nodes)))

        const envelope = toFrontmatter({ data: (file.meta as MdMeta | undefined)?.frontmatter, stringify })

        return joinSections([file.banner, envelope, body, file.footer])
      },
    }
  },
})
