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
import { defineConfig } from 'kubb/config'
import { adapterArazzo } from '@kubb/adapter-arazzo'

export default defineConfig({
  input: './workflows.arazzo.yaml',
  output: {
    path: './src/gen',
  },
  adapter: adapterArazzo(),
})
```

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
