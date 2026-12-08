---
'@kubb/studio': minor
'@kubb/cli': minor
---

Use the `FileChange` names from `@kubb/core` in the Kubb Studio protocol and in `kubb studio snapshot --json`.

- Type a dry run's `changes` as `FileChange`, with `additions` and `deletions`. `DryRunChange` is removed.
- Rename the snapshot lists `changed` and `removed` to `modified` and `deleted`. Update Kubb Studio together with this release.

```diff
- { "added": [], "changed": ["src/gen/pet.ts"], "removed": [] }
+ { "added": [], "modified": ["src/gen/pet.ts"], "deleted": [] }
```
