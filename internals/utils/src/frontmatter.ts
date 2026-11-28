/**
 * Wraps `data` in a YAML frontmatter envelope, `---\n<yaml>\n---`, or returns `''` for a missing or empty object.
 * `parserMd` and `<Frontmatter>` both pass `yaml`'s `stringify`, so both print the same bytes.
 */
export function toFrontmatter({
  data,
  stringify,
}: {
  data: Record<string, unknown> | null | undefined
  stringify: (data: Record<string, unknown>) => string
}): string {
  return data && Object.keys(data).length ? `---\n${stringify(data).trimEnd()}\n---` : ''
}
