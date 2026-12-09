---
'@kubb/studio': minor
---

Breaking: `@kubb/studio` no longer creates CI builds, and no longer exports a function for them. Use `createBuild` from the new `@kubb/build` package. It takes the same options without `packageName`, since Studio names the package after the project:

```diff
- import { createSnapshot } from '@kubb/studio'
+ import { createBuild } from '@kubb/build'

- await createSnapshot({ apiKey, configs, id, name, packageName, version })
+ await createBuild({ apiKey, configs, id, name, version }).publish()
```

`@kubb/studio` now holds only the Studio connection. `@kubb/studio/protocol` still exports the build upload types `BuildUploadMetadata`, `BuildChanges`, `BranchBuildChanges`, and `PublishedBuild`, and `MAX_BUILD_BYTES`. The upload format is unchanged.
