---
'kubb': minor
'unplugin-kubb': minor
---

Remove `@kubb/parser-md`. `defineConfig` no longer adds `parserMd()`, so the default parsers are `parserTs()` and `parserTsx()`. If your config lists `parserMd()`, remove it and its import.

Kubb still writes a `.md` file, as its sources joined by a blank line, without the file's `banner` and `footer`. It no longer prints `file.meta.frontmatter`: use `<Frontmatter>` from `kubb/jsx`.
