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

# @kubb/studio

Kubb Studio client runtime.

Connects a Kubb project to [Kubb Studio](https://kubb.studio) through typed Cap'n Web RPC over one
authenticated WebSocket. It backs the `kubb studio` CLI command and the `kubblabs/kubb-runner` Docker
image. CI builds live in [`@kubb/build`](https://npmx.dev/package/@kubb/build). `serveRunner` serves the same commands to one
local peer over a pipe, which is how Studio's sandbox runs Kubb in the browser.

Most people never install this directly. Reach for `kubb studio` instead, which pairs your machine
and runs this for you.

## Installation

```shell
npm install @kubb/studio
```

## Permissions

Every permission is off by default, and each covers one trust boundary:

| Option            | What it grants                                                                                                                   |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `allowWrite`      | Generated files are written to the project. Off means the runner writes them to a temporary folder and deletes it after the run. |
| `allowExec`       | The formatter, the linter, and `output.postGenerate` run as child processes. They run only when `allowWrite` is on too.          |
| `allowConfigEdit` | Studio may change plugin options in `kubb.config.ts`.                                                                            |
| `allowAdd`        | Studio may install extensions with `kubb add`, which adds them to `kubb.config.ts`.                                              |
| `allowUpdate`     | Studio may update installed extensions with `kubb update`. `kubb.config.ts` stays as it is.                                      |
| `allowRemove`     | Studio may remove extensions with `kubb remove`, which removes them from `kubb.config.ts`.                                       |
| `allowInputEdit`  | Studio may save the spec it sends and point `input` in `kubb.config.ts` at it.                                                   |
| `allowRead`       | Studio may read existing output files and the files a generation produced.                                                       |
| `allowReadInput`  | Studio may read back the parsed spec (the Kubb AST) and the OpenAPI document a run generated from.                               |

## Serve a local peer

`serveRunner` needs no pairing or token. `lineTransport` sends one JSON message per line, here over stdin and stdout,
and ends `output` when the session ends:

```ts
import { lineTransport, serveRunner } from '@kubb/studio'

await serveRunner({
  transport: lineTransport({ input: process.stdin, output: process.stdout }),
  configPath: 'kubb.config.ts',
  loadConfigs,
  version: '1.0.0',
  runnerType: 'managed',
})
```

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

[npm-version-src]: https://shieldcn.dev/npm/v/@kubb/studio.svg?variant=secondary&size=xs&theme=zinc&mode=dark
[npm-version-href]: https://npmx.dev/package/@kubb/studio
[npm-downloads-src]: https://shieldcn.dev/npm/dm/@kubb/studio.svg?variant=secondary&size=xs&theme=zinc&mode=dark
[npm-downloads-href]: https://npmx.dev/package/@kubb/studio
[stars-src]: https://shieldcn.dev/github/stars/kubb-labs/kubb.svg?variant=secondary&size=xs&theme=zinc&mode=dark
[stars-href]: https://github.com/kubb-labs/kubb
[license-src]: https://shieldcn.dev/npm/license/@kubb/studio.svg?variant=secondary&size=xs&theme=zinc
[license-href]: https://github.com/kubb-labs/kubb/blob/main/LICENSE
[node-src]: https://shieldcn.dev/npm/node/@kubb/studio.svg?variant=secondary&size=xs&theme=zinc&mode=dark
[node-href]: https://npmx.dev/package/@kubb/studio
