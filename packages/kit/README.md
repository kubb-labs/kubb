<div align="center">
  <a href="https://kubb.dev" target="_blank" rel="noopener noreferrer">
    <img src="https://kubb.dev/og.png" alt="Kubb banner">
  </a>

[![npm version][npm-version-src]][npm-version-href]
[![npm downloads][npm-downloads-src]][npm-downloads-href]
[![Stars][stars-src]][stars-href]
[![License][license-src]][license-href]
[![Node][node-src]][node-href]

<h4>
<a href="https://kubb.dev" target="_blank">Documentation</a>
<span> · </span>
<a href="https://github.com/kubb-labs/kubb/issues/" target="_blank">Report Bug</a>
<span> · </span>
<a href="https://github.com/kubb-labs/kubb/issues/" target="_blank">Request Feature</a>
</h4>
</div>

<br />

# @kubb/kit

### Authoring toolkit for Kubb plugins

`@kubb/kit` gathers the helpers you call when you author a plugin, template, adapter, or resolver: `defineExtension`, `defineTemplate`, `createResolver`, the `ast` namespace with its `ast.factory` node builders, and the types that go with them. It sits next to the `kubb` package, which is where end users configure and run builds. `kubb/kit` re-exports this package, so most consumers reach it through `kubb/kit` rather than installing `@kubb/kit` directly.

## Installation

Install `kubb` and import from the `kubb/kit` subpath, rather than depending on `@kubb/kit` directly.

```bash
bun add -D kubb
# or
pnpm add -D kubb
# or
npm install -D kubb
```

## Usage

```typescript
import { ast, defineExtension, defineTemplate } from 'kubb/kit'

const schemaComment = defineTemplate({
  kind: 'Schema',
  render(node) {
    return [
      ast.factory.createFile({
        path: `${node.name}.ts`,
        baseName: `${node.name}.ts`,
        sources: [ast.factory.createSource({ nodes: [ast.factory.createText(`// ${node.name}\n`)] })],
      }),
    ]
  },
})

export const pluginExample = defineExtension({
  kind: 'plugin',
  meta: { name: 'plugin-example' },
  setup: () => ({ templates: [schemaComment] }),
})
```

## What is in the box

`defineExtension` wraps a plugin or an adapter into the shape the build engine expects. Set `kind` to `'plugin'` or `'adapter'`. For a plugin, it is the `defineExtension` of `@kubb/core` with JSX as what a template can return. `defineTemplate` wraps a template.

`createResolver`, `Resolver`, and the plugin types, such as `PluginType`, `PluginParts`, `Template`, and `TemplateContext`, come from `@kubb/core`. `@kubb/kit` re-exports them, so one import covers a plugin.

`ast.factory` holds the node builders a template calls to construct the file, schema, and operation nodes it returns. `Diagnostics` is the structured error a plugin throws to report a problem with a location and a fix suggestion.

`macroDedupeUnion`, `macroDiscriminatorEnum`, and `macroEnumName` are the built-in macro presets. `macroDedupeUnion` is a macro. `macroDiscriminatorEnum({ … })` and `macroEnumName({ … })` take options and return one. Pass a macro to `ast.macro.apply`, or return it in the `macros` of a plugin's `setup`. Build a custom macro with `defineMacro` instead.

`childName`, `enumPropName`, and `mergeAdjacentObjectsLazy` are schema-name helpers a template or macro calls while shaping output. Ref and graph helpers live on `ast.ref` and `ast.graph`, such as `ast.ref.getName`, `ast.graph.getCircularNames`, and `ast.graph.getUsedNames`.

Rounding out the package are the types every plugin, template, adapter, and resolver author references, among them `PluginType`, `TemplateContext`, `ResolveFileOptions`, and `AdapterType`.

## Why a separate package from `@kubb/core`

`@kubb/core` holds the plugin contract and runs the build engine: the build pipeline, the template runtime, the barrel files, and the file manager. `@kubb/kit` adds what an author calls on top of the contract: the JSX renderer, `defineTemplate`, the spec adapter, the macros, and the casing and text helpers. It keeps the two apart, the same way `@kubb/ast` and `@kubb/renderer-jsx` keep the AST layer and JSX apart from the engine that drives them.

## Supporting Kubb

Kubb is an open source project, and its development is funded entirely by sponsors. If you would like to become a sponsor, please consider:

- [Become a Sponsor on GitHub](https://github.com/sponsors/stijnvanhulle)
- [See sponsorship tiers and our sponsors](https://kubb.dev/sponsors)

<p align="center">
  <a href="https://github.com/sponsors/stijnvanhulle">
    <img src="https://raw.githubusercontent.com/stijnvanhulle/sponsors/main/sponsors.svg" alt="My sponsors" />
  </a>
</p>

## Test a template

`renderTemplate` from `kubb/kit/testing` renders one template without a spec file, and works in any test runner. See [Testing](https://kubb.dev/docs/6.x/reference/kit/testing).

## License

[MIT](https://github.com/kubb-labs/kubb/blob/main/LICENSE)

<!-- Badges -->

[npm-version-src]: https://shieldcn.dev/npm/v/@kubb/kit.svg?variant=secondary&size=xs&theme=zinc&mode=dark
[npm-version-href]: https://npmx.dev/package/@kubb/kit
[npm-downloads-src]: https://shieldcn.dev/npm/dm/@kubb/kit.svg?variant=secondary&size=xs&theme=zinc&mode=dark
[npm-downloads-href]: https://npmx.dev/package/@kubb/kit
[stars-src]: https://shieldcn.dev/github/stars/kubb-labs/kubb.svg?variant=secondary&size=xs&theme=zinc&mode=dark
[stars-href]: https://github.com/kubb-labs/kubb
[license-src]: https://shieldcn.dev/npm/license/@kubb/kit.svg?variant=secondary&size=xs&theme=zinc
[license-href]: https://github.com/kubb-labs/kubb/blob/main/LICENSE
[node-src]: https://shieldcn.dev/npm/node/@kubb/kit.svg?variant=secondary&size=xs&theme=zinc&mode=dark
[node-href]: https://npmx.dev/package/@kubb/kit
