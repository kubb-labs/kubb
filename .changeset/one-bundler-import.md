---
'kubb': patch
'unplugin-kubb': major
---

Remove the bundler imports of `unplugin-kubb`. Import the plugin from `kubb`, which has the same nine:

```diff
- import kubb from 'unplugin-kubb/vite'
+ import kubb from 'kubb/vite'
```

`unplugin-kubb` itself stays. Its `unplugin` export has the plugin of every bundler, such as `unplugin.vite`.

The peer ranges now start at Rollup 3.1 and esbuild 0.13, the oldest versions tested.
