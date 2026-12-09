---
"@kubb/sandbox": minor
---

Add `@kubb/sandbox`, which restores Kubb's browser sandbox in a browser tab with the Kubb runner already running. It downloads the sandbox build of its own version, so Kubb Studio needs no Unkernel version or sandbox folder of its own. `saveExtension()` keeps an added extension on the device by its package name and version, and the next start restores it in about a second instead of installing it again.

```ts
import { createSandbox } from '@kubb/sandbox'

const sandbox = createSandbox({ baseUrl: '/sandbox' })
const connection = await sandbox.start({ report: { step: () => {}, download: () => {}, line: console.info } })
```
