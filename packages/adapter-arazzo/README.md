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
<a href="https://kubb.dev/extensions/kubb-labs/adapter-arazzo" target="_blank">Documentation</a>
<span> · </span>
<a href="https://github.com/kubb-labs/kubb/issues/" target="_blank">Report Bug</a>
<span> · </span>
<a href="https://github.com/kubb-labs/kubb/issues/" target="_blank">Request Feature</a>
</h4>
</div>

<br />

# @kubb/adapter-arazzo

### Arazzo workflow adapter for Kubb

Parses and validates Arazzo 1.0 and 1.1 specifications, resolves referenced OpenAPI descriptions and nested Arazzo sub-workflows, and transforms them into a `@kubb/ast` `InputNode` for downstream code generation plugins.

## Installation

```bash
bun add @kubb/adapter-arazzo
# or
pnpm add @kubb/adapter-arazzo
# or
npm install @kubb/adapter-arazzo
```

## Usage

Use `adapterArazzo` inside your `kubb.config.ts`:

```typescript
import { defineConfig } from 'kubb'
import { adapterArazzo } from '@kubb/adapter-arazzo'

export default defineConfig({
  input: './workflows.arazzo.yaml',
  output: {
    path: './src/gen',
  },
  adapter: adapterArazzo(),
})
```

`input` accepts a file path, a URL, an inline JSON or YAML string, or a parsed Arazzo document object.

## API

### `adapterArazzo(options?)`

Creates the Arazzo adapter instance. Pass it as `adapter` in `defineConfig`.

### `adapterArazzoName`

The adapter's name, `'arazzo'`. Use it to identify this adapter in a Kubb config.

### `ARAZZO_EXTENSION_KEY`

Extension key (`'x-kubb-arazzo'`) used on each emitted workflow `GenericOperationNode`.

### Types

The package re-exports Arazzo document and resolved metadata types (`ArazzoDocument`, `ArazzoWorkflow`, `ArazzoStep`, `ResolvedWorkflowExtension`, `ResolvedWorkflowStep`, `ResolvedWorkflowStepTarget`) along with option types (`AdapterArazzo`, `AdapterArazzoOptions`, `AdapterArazzoResolvedOptions`).

## Supporting Kubb

Kubb is an open source project, and its development is funded entirely by sponsors. If you would like to become a sponsor, please consider:

- [Become a Sponsor on GitHub](https://github.com/sponsors/stijnvanhulle)
- [See sponsorship tiers and our sponsors](https://kubb.dev/sponsors)

<p align="center">
  <a href="https://github.com/sponsors/stijnvanhulle">
    <img src="https://raw.githubusercontent.com/stijnvanhulle/sponsors/main/sponsors.svg" alt="My sponsors" />
  </a>
</p>

## License

[MIT](https://github.com/kubb-labs/kubb/blob/main/licenses/LICENSE-MIT)

[npm-version-src]: https://shieldcn.dev/npm/v/@kubb/adapter-arazzo.svg?variant=secondary&size=xs&theme=zinc&mode=dark
[npm-version-href]: https://npmx.dev/package/@kubb/adapter-arazzo
[npm-downloads-src]: https://shieldcn.dev/npm/dm/@kubb/adapter-arazzo.svg?variant=secondary&size=xs&theme=zinc&mode=dark
[npm-downloads-href]: https://npmx.dev/package/@kubb/adapter-arazzo
[stars-src]: https://shieldcn.dev/github/stars/kubb-labs/kubb.svg?variant=secondary&size=xs&theme=zinc&mode=dark
[stars-href]: https://github.com/kubb-labs/kubb
[license-src]: https://shieldcn.dev/npm/license/@kubb/adapter-arazzo.svg?variant=secondary&size=xs&theme=zinc
[license-href]: https://github.com/kubb-labs/kubb/blob/main/LICENSE
[node-src]: https://shieldcn.dev/npm/node/@kubb/adapter-arazzo.svg?variant=secondary&size=xs&theme=zinc&mode=dark
[node-href]: https://npmx.dev/package/@kubb/adapter-arazzo
