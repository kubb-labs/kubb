---
'kubb': minor
'unplugin-kubb': minor
'@kubb/renderer-jsx': minor
---

Remove `@kubb/parser-md`. `defineConfig` no longer adds `parserMd()`, so the default parsers are `parserTs()` and `parserTsx()`. If your config lists `parserMd()`, remove it and its import.

Remove the Markdown components `Callout`, `Frontmatter`, `Heading`, `List` and `Paragraph` from `kubb/jsx`. Write Markdown as text in `<Raw>`.

Kubb still writes a `.md` file, as its sources joined by a blank line, without the file's `banner` and `footer`. It no longer prints `file.meta.frontmatter`.
