---
'@kubb/studio': patch
---

Build a snapshot's `dist` with the `tsdown` on `PATH` when the project has none, as kubb-labs/action provides it.

- Ignore the project's own `tsdown.config.ts`, and keep its `tsconfig.json` and build target.
