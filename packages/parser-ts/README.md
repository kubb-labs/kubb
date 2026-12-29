# @kubb/parser-ts

> [!WARNING]
> Deprecated. Kubb prints TypeScript and TSX itself, so this package is no longer needed. Kubb v6 removes it.

`parserTs` and `parserTsx` still work, so existing configs and tests keep building:

- In `defineConfig`, `parsers: [parserTs({ extension })]` sets `output.extension`. Kubb reports `KUBB_DEPRECATED`.
- In tests, `parserTs().parse(file)` prints a file the way Kubb writes it.

## Migrate

Remove `parsers` and the `@kubb/parser-ts` import, and move `extension` to `output.extension`:

```ts
import { defineConfig } from 'kubb'

export default defineConfig({
  input: './petStore.yaml',
  output: { path: './src/gen', extension: { '.ts': '.js' } },
})
```

In tests, replace `parserTs().parse(file)` with `createFilePrinter().print(file)` from `@kubb/core`.
