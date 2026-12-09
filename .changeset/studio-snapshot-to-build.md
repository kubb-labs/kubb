---
'@kubb/studio': minor
'@kubb/cli': minor
'@kubb/core': minor
---

Kubb Studio calls snapshots builds now. `kubb studio snapshot` is now `kubb studio build`, with the same flags. The old command is removed, with no alias.

```diff
- npx kubb studio snapshot --json
+ npx kubb studio build --json
```

- The `--json` output names the package URL `buildIdUrl` instead of `snapshotIdUrl`. Every other field stays the same.
- The upload goes to `POST /v1/builds` and polls `GET /v1/builds/{id}`, and reads `{ build }` from the response. The tarball part is named `build.tgz`.
- `@kubb/studio` drops `createSnapshot` and `createSnapshotPackage`. Use `createBuild` from the new `@kubb/build` package instead.
- `@kubb/studio/protocol` renames `MAX_SNAPSHOT_BYTES` to `MAX_BUILD_BYTES`, `SnapshotUploadMetadata` to `BuildUploadMetadata`, `SnapshotChanges` to `BuildChanges`, `BranchSnapshotChanges` to `BranchBuildChanges`, and `PublishedSnapshot` to `PublishedBuild`.
- The `KUBB_SNAPSHOT_FAILED` diagnostic is now `KUBB_STUDIO_BUILD_FAILED`, and `Diagnostics.code.snapshotFailed` is now `Diagnostics.code.studioBuildFailed`.
- To upgrade, use a Kubb Studio that serves `/v1/builds`, and replace `kubb studio snapshot` with `kubb studio build` in CI. Kubb Studio answers the old routes with 410 Gone.
