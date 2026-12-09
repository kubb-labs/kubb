---
'@kubb/cli': minor
---

`kubb studio build` no longer needs tsdown in the project or on `PATH`. It packs the build with `@kubb/build`, which brings its own tsdown. A CI job that runs only `npx kubb studio build` now publishes a build.

The CLI uses the `@kubb/build` the project installs. When there is none, it fetches the version that matches the CLI into `~/.kubb/cache/build` with npm. When that fetch fails, the error asks you to add `@kubb/build` as a devDependency. `@kubb/build` is not a dependency of the CLI, so `kubb` stays as small as before.

You can remove `tsdown` from a project that only installed it for `kubb studio build`.
