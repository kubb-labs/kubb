---
'@kubb/ast': major
'@kubb/core': major
---

Remove the entry points and exports that nothing uses.

- Remove the subpaths of `@kubb/ast`, from `@kubb/ast/factory` to `@kubb/ast/schema`. Each one is a namespace of `ast`, so `@kubb/ast/http` is `ast.http`.
- Remove `createFileInliner` and `FileInliner` from `@kubb/core`, with the types `FileInlinerOptions`, `InlineResult`, and `InlineTarget`. A build still puts inline files in place.
