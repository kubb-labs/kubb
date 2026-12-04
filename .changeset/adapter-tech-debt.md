---
'@kubb/adapter-oas': patch
'@kubb/ast': patch
'@kubb/parser-ts': patch
'@kubb/parser-md': patch
---

Fix several edge cases in the OpenAPI adapter, the AST, and the TypeScript and Markdown parsers.

- `@kubb/adapter-oas` reads a schema that is `null`, such as an empty YAML value, as the empty schema and warns at its pointer, instead of throwing a `TypeError`.
- Without `security`, a `$ref` outside the folder or origin of the input now reports a `KUBB_ACCESS_REFUSED` warning. Kubb still reads it; set `security` to allow it.
- A circular object passed as `input` no longer overflows the stack while Kubb looks for `$id` and external refs.
- Kubb stops reading a remote document or `$ref` larger than 256 MB.
- A validation worker that fails to start or crashes is reported as a warning, instead of validating on the main thread without a word.
- With `enums: 'root'`, an inline enum that gets the name of another but allows other values stays inline, with a warning, instead of taking the other enum's values.
- `@kubb/parser-md` writes frontmatter above the banner, so it stays frontmatter.
- `@kubb/parser-ts` keeps the extension of an import that is not a source file, such as `./data.json` or `./pet.schema`.
- `@kubb/ast` computes the `id` of a file once per path, and exports the code-node text fields as `ast.node.textFields`.
