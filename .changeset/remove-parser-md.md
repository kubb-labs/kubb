---
'kubb': minor
'unplugin-kubb': minor
'@kubb/renderer-jsx': minor
---

Remove `@kubb/parser-md`. The default parsers are `parserTs()` and `parserTsx()`.

- Remove `parserMd()` and its import from your config.
- Write Markdown as text in `<Raw>`. `Callout`, `Frontmatter`, `Heading`, `List` and `Paragraph` are gone from `kubb/jsx`.
- Kubb writes a `.md` file without its `banner`, `footer` and `file.meta.frontmatter`.
