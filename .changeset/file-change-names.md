---
'@kubb/core': minor
'@kubb/cli': minor
---

Name line counts `additions` and `deletions` in the `json` report and the `@kubb/core` reporter types.

- Rename `ChangedFile` to `FileChange`, and export its status union as `FileStatus`.
- Rename the counts in `files`, `check.files`, and `fileChanges` of `kubb generate --reporter json`.

```diff
- { "path": "src/gen/pet.ts", "status": "modified", "linesAdded": 2, "linesRemoved": 1 }
+ { "path": "src/gen/pet.ts", "status": "modified", "additions": 2, "deletions": 1 }
```
