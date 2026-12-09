---
'@kubb/build': minor
---

New package that creates Kubb Studio builds. Its one `build()` function generates the project, packs the output as an npm tarball, and uploads it to Studio. `kubb studio build` calls it.

`@kubb/build` depends on a tsdown version that Kubb pins, and compiles the build's `dist` files with it. A project no longer needs tsdown in its dependencies or on `PATH` to publish a build.
