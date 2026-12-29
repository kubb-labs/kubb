---
'@kubb/adapter-oas': major
'@kubb/ast': major
'@kubb/core': major
'@kubb/kit': major
'@kubb/parser-ts': major
'@kubb/renderer-jsx': major
'kubb': major
'unplugin-kubb': major
---

Remove every API that Kubb v5 deprecated.

- A plugin's `setup` returns its parts, and hooks and templates read the build from `ctx`.
- `ImportNode`, `ExportNode`, and `SourceNode` keep only `names`, `space`, and `export`.
- To upgrade, replace each API in the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5) while you are still on v5.

```diff [plugin-example.ts]
- setup() { this.addTemplate(template) }
+ setup: (options) => ({ options, templates: [template] })
```
