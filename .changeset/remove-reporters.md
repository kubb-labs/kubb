---
'@kubb/core': patch
'@kubb/cli': patch
'kubb': patch
'unplugin-kubb': patch
---

Remove reporters. Kubb prints a rich view in a terminal and plain text in CI and for AI agents.

- Remove `--reporter` from `kubb generate` and `kubb validate`, with the JSON report and the `.kubb` log file.
- Remove `createReporter`, `cliReporter`, `jsonReporter`, and the `Reporter` types from `@kubb/core`. `printSummary` prints one config's summary.
- To upgrade, drop `reporters` from your config and `--reporter` from your scripts.

```diff
  export default defineConfig({
    input: './openapi.yaml',
-   reporters: [],
  })
```
