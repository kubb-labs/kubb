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

# @kubb/build

Generates a Kubb project, packs the output as an npm package, and publishes it to
[Kubb Studio](https://kubb.studio) as a build. `kubb studio build` uses it. The `kubblabs/kubb-runner`
Docker image ships it, so the command works there without a fetch.

The package compiles the build's `dist` files with the tsdown it depends on, so the project needs no
tsdown of its own.

Most people never install this directly. `kubb studio build` uses the `@kubb/build` the project
installs, or fetches the version that matches the CLI. Add it as a devDependency when your CI cannot
reach the npm registry:

```shell
npm install -D @kubb/build
```

## Usage

```ts
import { createBuild } from '@kubb/build'

const build = createBuild({
  apiKey: process.env.KUBB_TOKEN!,
  configs,
  id: 'gh:123:pr-4',
  name: 'acme/api#4',
  bump: 'minor',
})

const published = await build.publish()
```

`publish()` runs three steps. It generates every config entry like `kubb generate`, packs the files with a
compiled `dist` into a tarball, and uploads it to Studio. It resolves with the build Studio stored.

To run a step on its own, call `build.generate()` for the files or `build.pack()` for the tarball. A later
step reuses their result.

Studio names the package after the project the key builds, and works out the version from `version`, `bump`, or
`packageJsonVersion`.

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

<!-- Badges -->

[npm-version-src]: https://shieldcn.dev/npm/v/@kubb/build.svg?variant=secondary&size=xs&theme=zinc&mode=dark
[npm-version-href]: https://npmx.dev/package/@kubb/build
[npm-downloads-src]: https://shieldcn.dev/npm/dm/@kubb/build.svg?variant=secondary&size=xs&theme=zinc&mode=dark
[npm-downloads-href]: https://npmx.dev/package/@kubb/build
[stars-src]: https://shieldcn.dev/github/stars/kubb-labs/kubb.svg?variant=secondary&size=xs&theme=zinc&mode=dark
[stars-href]: https://github.com/kubb-labs/kubb
[license-src]: https://shieldcn.dev/npm/license/@kubb/build.svg?variant=secondary&size=xs&theme=zinc
[license-href]: https://github.com/kubb-labs/kubb/blob/main/LICENSE
[node-src]: https://shieldcn.dev/npm/node/@kubb/build.svg?variant=secondary&size=xs&theme=zinc&mode=dark
[node-href]: https://npmx.dev/package/@kubb/build
