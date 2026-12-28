---
'@kubb/core': minor
'@kubb/kit': minor
'@kubb/adapter-oas': minor
'@kubb/parser-ts': minor
---

Define a parser with its members directly on the definition, like a plugin and an adapter. `setup` resolves the user's options with `setOptions`, and `parse` gets them as `options`. This replaces `build` and `defineParser`, which are removed: move what `build` returned to the definition.

```ts
type Options = { separator?: string }

export const parserText = defineExtension<Options, object, unknown, Required<Options>>({
  kind: 'parser',
  meta: { name: 'text' },
  setup({ separator = '\n' }) {
    this.setOptions({ separator })
  },
  match: (file) => file.extname === '.txt',
  parse: (file, { options }) => file.sources.map((source) => source.name).join(options.separator),
  print: (...nodes) => nodes.map(String).join('\n'),
})
```

`match` tells which files a parser prints, like `match` on an adapter. It replaces `extNames`, which is removed: change `extNames: ['.txt']` to `match: (file) => file.extname === '.txt'`.

A config that lists an adapter or parser factory without calling it now fails with `KUBB_INVALID_PLUGIN_OPTIONS`. A crash in a parser's `inline`, or in an adapter's `settle` or `validate`, now names the extension. An incompatible adapter or parser no longer counts as a failed plugin.

Deprecate the type `AdapterOasResolvedOptions`. Use `AdapterOas['resolvedOptions']`, which no longer lists the unused `macros`. The `macros` option of `adapterOas` still works.
