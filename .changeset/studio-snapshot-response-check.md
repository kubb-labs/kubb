---
'@kubb/studio': patch
---

Check the snapshot Studio returns before `createSnapshot` hands it to the CLI: `id`, `url`, `snapshotIdUrl`, `agent.id`, and the shape of `changes` and `branchChanges`. A malformed answer now fails with `Kubb Studio returned no snapshot` instead of a `TypeError` while printing.
