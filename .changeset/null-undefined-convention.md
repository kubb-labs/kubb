---
'@kubb/core': major
'@kubb/ast': major
'@kubb/kit': major
'@kubb/schema-json': major
'@kubb/renderer-jsx': major
'@kubb/studio': major
'@kubb/adapter-oas': patch
'@kubb/build': patch
'@kubb/cli': patch
'unplugin-kubb': patch
---

Use `undefined` for a value that is not there, and keep `null` for a value that is `null` on purpose.

These return or hold `undefined` where they had `null`:

- `@kubb/core`: `ResolvedPluginOptions.group`, `resolver.default.banner()` and `footer()`, `resolver.default.options()` and `ctx.from().options()`, `FinalizeContext.adapter`, `GenerateResult.input` and `document`, `RefName.import`. An adapter can leave `document` out of its `parse` result. A successful `CommandResult` has no `error` key.
- `@kubb/ast`: `ast.schema.narrow()`, `ast.ref.getName()`, `SchemaNode.name`, `InputMeta.baseURL`, and the File and Code node fields such as `banner`, `footer`, `export` and `root`. `ContentNode.keysToOmit` is left out when there is nothing to omit.
- `@kubb/kit`: `childName()`, and the `parentName` and `prefix` options no longer take `null`.
- `@kubb/schema-json`: `Refs.resolve()`, `resolveNode()`, `resolveMergedNode()` and `deref()`.
- `@kubb/renderer-jsx`: the `File`, `Code`, `Const`, `Function` and `Type` props no longer take `null`. `kubb-file` has no `id` prop.
- `@kubb/studio`: the `@kubb/studio/protocol` types use `x?: T`, and the runner leaves a key out where it sent `undefined`. `GenerateInput.config` is optional.

```diff
- if (resolver.default.options(node, { options }) === null) return
+ if (resolver.default.options(node, { options }) === undefined) return
```

Fixes:

- A `default: null` on a schema that is not nullable is no longer replaced by the default of its `$ref` target or `allOf` member.
- A request or response body with `schema: false` is typed `never`.
- `integerType: undefined` keeps the `'bigint'` default, and a plugin option set to `undefined` keeps its default.
- The `at:` line of a diagnostic at the root of the spec is printed again in the agent layout.
- Two union members that differ only by an unset name are deduped.
- `kubb studio build` accepts a reply where Kubb Studio sends `null` for an optional field.
- The runner treats `null` in an optional request field as not sent, and no longer lets an `undefined` option value from Kubb Studio overwrite the option on disk.
- `<Schema>` renders its children when the printer returns an empty string.
- `kubb init` no longer fails on a `package.json` without a `scripts` object.
