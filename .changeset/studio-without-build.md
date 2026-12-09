---
'@kubb/studio': minor
---

Breaking: `@kubb/studio` no longer creates CI builds, and no longer exports a function for them. Use `build` from the new `@kubb/build` package, which takes the same options:

```diff
- import { createSnapshot } from '@kubb/studio'
+ import { build } from '@kubb/build'

- await createSnapshot({ apiKey, configs, id, name, packageName, version })
+ await build({ apiKey, configs, id, name, packageName, version })
```

`@kubb/studio` now holds only the Studio connection. `@kubb/studio/protocol` still exports the build upload types `BuildUploadMetadata`, `BuildChanges`, `BranchBuildChanges`, and `PublishedBuild`, and `MAX_BUILD_BYTES`. The upload format is unchanged.
