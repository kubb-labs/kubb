---
'@kubb/core': minor
'@kubb/parser-ts': minor
'@kubb/studio': minor
---

Link each schema and operation in the spec to where it was generated.

- `@kubb/core`: a parser can set `render`, which returns the printed text and where each source sits in it. `kubb:file:processed` passes these as `spans`.
- `@kubb/parser-ts`: `parserTs` and `parserTsx` set `render`, with the offset of each declared name, such as `Pet` in `export type Pet = {`.
- `@kubb/studio`: with `--allow-read-ast`, the agent sends a source index with each generation: the file, line and column of each generated declaration, the operations that use each schema, and where each key sits in a local or inline spec.
