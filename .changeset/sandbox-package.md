---
"@kubb/sandbox": minor
---

Add `@kubb/sandbox`, which restores Kubb's browser sandbox in a browser tab with the Kubb runner already running. It downloads the sandbox build of its own version, so Kubb Studio needs no Unkernel version or sandbox folder of its own.

```ts
import { bootSandbox } from '@kubb/sandbox'

const machine = await bootSandbox({ baseUrl: '/sandbox', report: { step: () => {}, download: () => {}, line: console.info } })
```
