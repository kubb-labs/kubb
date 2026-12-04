---
'@kubb/studio': patch
---

Kubb Studio can set an adapter option, such as `integerType`, in a `kubb.config.ts` that sets no `adapter`. The agent writes `adapter: adapterOas({ ... })` and its import, since the config runs `adapterOas()` by default. It refused with "@kubb/adapter-oas is not the config's adapter" before.
