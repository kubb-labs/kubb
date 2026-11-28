---
'@kubb/studio': patch
---

Publish `kubb studio snapshot` without installing `tsdown` in the project.

- Run a pinned tsdown through `npx` when the project has none, using the registry from the project's `.npmrc`.
- Ignore the project's own `tsdown.config.ts` when building the snapshot's `dist` files.
