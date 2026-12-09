---
'@kubb/studio': minor
'@kubb/cli': minor
---

Kubb Studio can ask a connected runner to build a package.

- The runner protocol gains `build`. Studio sends a short-lived ID token for the run, like GitHub Actions OIDC. The runner exchanges it at `/v1/ci/token` for a CI key that works for that run only, then publishes with `createBuild(options).publish()` from `@kubb/build`.
- A build needs `--allow-write`. Without `--allow-exec`, the runner skips the formatter, the linter, and `output.postGenerate`.
- `kubb studio start` loads `@kubb/build` from the project, so a project that builds from Studio adds it as a devDependency. Without it, the build fails with `Missing dependency: @kubb/build` and the `npm i -D @kubb/build` command to fix it. The Docker runner refuses the build with `Missing dependency: @kubb/build` when its image has none.
