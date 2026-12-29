---
'@kubb/core': major
'@kubb/kit': major
---

Make `setup` the one place where a plugin registers its options, files and templates.

- Remove `ctx.setOptions`, `ctx.injectFile`, the `kubb:plugin:setup` hook and the four `kubb:plugin:visit:*` hooks.
- Let a plugin written against `@kubb/core` return `{ options, files, visitor }` from `setup`.
- To upgrade, return `options` and `files` from `setup`, and move a visit hook into a template. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#plugin-authors).

```diff [plugin-example.ts]
- setup(options, ctx) { ctx.setOptions(options); ctx.injectFile(file) }
+ setup: (options) => ({ options, files: [file] })
```
