---
'@kubb/build': minor
---

New package that creates Kubb Studio builds. `createBuild(options)` returns a build with three steps: `generate()` for the files, `pack()` for the npm tarball, and `publish()`, which uploads the tarball to Studio and runs the earlier steps when needed. `kubb studio build` calls `publish()`.

`@kubb/build` depends on a tsdown version that Kubb pins, and compiles the build's `dist` files with it. A project no longer needs tsdown in its dependencies or on `PATH` to publish a build.
