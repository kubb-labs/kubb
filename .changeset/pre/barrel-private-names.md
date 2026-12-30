---
'@kubb/plugin-barrel': patch
---

Accept two files that each declare a private helper with the same name in a `type: 'all'` barrel.

- The build failed with `KUBB_BARREL_DUPLICATE_EXPORT`, although neither file exports the helper.
