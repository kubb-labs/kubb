import { stringify } from 'yaml'

/**
 * Serializes `data` as a YAML frontmatter envelope, `---\n<yaml>\n---`, without a trailing newline.
 * Returns `''` for a missing or empty object. `parserMd` and the `<Frontmatter>` component both use it,
 * so either way gives the same bytes.
 */
export function toFrontmatter(data: Record<string, unknown> | null | undefined): string {
  return data && Object.keys(data).length ? `---\n${stringify(data).trimEnd()}\n---` : ''
}
