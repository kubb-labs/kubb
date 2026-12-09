# @kubb/sandbox

Restores Kubb's browser sandbox in a browser tab: a Linux machine, run by [Unkernel](https://github.com/pithings/unkernel), in which the Kubb runner already runs. [Kubb Studio](https://kubb.studio) uses it to run Kubb without an account or an install.

Each Kubb release builds the sandbox in [`sandbox/`](../../sandbox) and uploads it to a folder named after the version. This package downloads the folder of its own version, so it always restores a build made with the same Unkernel version.

## Install

```bash
npm install @kubb/sandbox
```

## Use

```ts
import { createSandbox } from '@kubb/sandbox'

const sandbox = createSandbox({ baseUrl: '/sandbox' })
const connection = await sandbox.start({
  report: { step: (step) => console.info(step), download: () => {}, line: (text) => console.info(text) },
})
// After `kubb add` succeeded in the guest: keeps the extension on this device for the next start.
await sandbox.saveExtension()
// Later: ends the machine and the connection.
sandbox.stop()
```

`start()` reads `alpine.erofs`, `kubb.erofs`, and `kubb.snap.gz` from `<baseUrl>/<version>/`. It resolves with the runner's connection as `readable` and `writable` streams, which `lineTransport` from `@kubb/studio` speaks. `stop()` ends the machine, and a new `start()` stops the one before it.

## Keep added extensions

An extension that `kubb add` installs lives in the machine's memory, so it is gone when the machine stops. `saveExtension()` packs the files the last add changed and keeps them in Cache Storage, by the Kubb version and the extension's package name and version. The next `start()` unpacks them before it connects, in the order they were added, which takes about a second instead of a new install. Each archive holds only what its add changed, on top of the ones before it, so adding an extension again adds a layer and drops none. An archive over 50 MB is not kept. When one does not unpack, `start()` forgets them all and resumes again without them. A new Kubb version starts empty, and `clearExtensions()` forgets them all.

## What the page needs

- Cross-origin isolation, so Unkernel can share memory with its worker.
- `connect-src` that allows the sandbox files, `https://registry.npmjs.org`, and `https://kubb.dev/registry/`. The guest reaches those two hosts over plain HTTP, which the page answers with `fetch()`, and nothing else.
- A browser with WebAssembly BigInt and JSPI. `start()` checks this first and fails with the missing features.
- Cache Storage, to keep the snapshot and added extensions between visits. Without it the snapshot downloads, and extensions install again, on each start.

Only stable Kubb releases upload a sandbox build, so a prerelease of this package has no folder to restore.
