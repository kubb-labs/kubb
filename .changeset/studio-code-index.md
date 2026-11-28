---
'@kubb/adapter-oas': patch
'@kubb/core': minor
'@kubb/parser-ts': minor
'@kubb/studio': minor
---

Link each schema and operation of the input to where it was generated.

- `@kubb/studio`: with `--allow-read-ast`, the agent sends a code index with each generation: the file, line and column of each generated declaration, the operations that use each schema, and where each key sits in a local input file.
- `@kubb/core`: a parser can set `declarations(text)`, which lists the names a file declares and where they start. Kubb Studio uses it to place generated code, so any parser can take part.
- `@kubb/parser-ts`: `parserTs` and `parserTsx` set `declarations`.
- `@kubb/adapter-oas`: `locate` finds a pointer that steps through an `allOf` the adapter added, such as the one it makes from `oneOf` next to `properties`, at the key the spec has.
