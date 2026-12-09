# @kubb/sandbox

Restores Kubb's browser sandbox in a browser tab: a Linux machine, run by [Unkernel](https://github.com/pithings/unkernel), in which the Kubb runner already runs. [Kubb Studio](https://kubb.studio) uses it to run Kubb without an account or an install.

Each Kubb release builds the sandbox in [`sandbox/`](../../sandbox) and uploads it to a folder named after the version. This package downloads the folder of its own version, so it always restores a build made with the same Unkernel version.

## Install

```bash
npm install @kubb/sandbox
```

## Use

```ts
import { bootSandbox } from '@kubb/sandbox'

const machine = await bootSandbox({
  baseUrl: '/sandbox',
  report: { step: (step) => console.info(step), download: () => {}, line: (text) => console.info(text) },
})
```

`bootSandbox` reads `alpine.erofs`, `kubb.erofs`, and `kubb.snap.gz` from `<baseUrl>/<version>/`. It resolves with the runner's connection as `readable` and `writable` streams, which `lineTransport` from `@kubb/studio` speaks, and `stop()` ends the machine.

## What the page needs

- Cross-origin isolation, so Unkernel can share memory with its worker.
- `connect-src` that allows the sandbox files, `https://registry.npmjs.org`, and `https://kubb.dev/registry/`. The guest reaches those two hosts over plain HTTP, which the page answers with `fetch()`, and nothing else.
- A browser with WebAssembly BigInt and JSPI. `bootSandbox` checks this first and fails with the missing features.
- Cache Storage, to keep the snapshot between visits. Without it the snapshot downloads on each start.
