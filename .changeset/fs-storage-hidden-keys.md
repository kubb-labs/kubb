---
'@kubb/core': patch
'@kubb/studio': patch
---

`fsStorage().readKeys()` now lists hidden files, such as the runtime files a run writes to `src/gen/.kubb`, as `memoryStorage` already did. `output.clean` deletes those files too. Kubb Studio no longer reports the `.kubb` files as changed on every run, and a dry run with `output.clean` now lists them when it would delete them.
