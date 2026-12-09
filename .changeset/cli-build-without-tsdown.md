---
'@kubb/cli': minor
---

`kubb studio build` no longer needs tsdown in the project or on `PATH`. It packs the build with `@kubb/build`, which brings its own tsdown.

`@kubb/build` is an optional peer of the CLI. Add it to a project that publishes builds, at the same version as `kubb`:

```shell
npm i -D @kubb/build
```

Without it, `kubb studio build` stops with an error that names the install command.

You can remove `tsdown` from a project that only installed it for `kubb studio build`.
