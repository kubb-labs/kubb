---
'@kubb/studio': patch
---

Export `loadModule`, the loader the CLI reads `kubb.config.ts` with. The Docker runner loads its config through it, so a config loads the same way under `kubb generate` and in Studio.
