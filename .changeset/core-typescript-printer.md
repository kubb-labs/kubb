---
'@kubb/core': patch
'@kubb/kit': patch
'@kubb/ast': patch
'kubb': patch
'@kubb/cli': patch
'@kubb/studio': patch
'unplugin-kubb': patch
---

Print TypeScript and TSX in `@kubb/core`, so a config no longer needs `parsers`.

- Deprecate `parsers` and `@kubb/parser-ts`. A config that sets them still builds, with a `KUBB_DEPRECATED` warning.
- Move the `extension` option of `parserTs` to `output.extension`.

```diff
- parsers: [parserTs({ extension: { '.ts': '.js' } })],
- output: { path: './src/gen' },
+ output: { path: './src/gen', extension: { '.ts': '.js' } },
```
