---
'@kubb/cli': minor
'@kubb/build': minor
---

`kubb studio build --publish "<command>" --published-url "<url>"` publishes a build to your own npm registry, S3 bucket, or Google Cloud Storage bucket. Studio reserves the version, the CLI packs the build and runs your command with `KUBB_TARBALL`, `KUBB_PACKAGE_NAME`, `KUBB_PACKAGE_VERSION`, and `KUBB_INTEGRITY` set, then reports the version, integrity, and URL to Studio. Studio never receives the package or your credentials. `@kubb/build` adds `createBuild().publishWith(push)` for the same flow, and the `--json` output adds `publishedUrl`. It needs a Kubb Studio with `POST /v1/builds/reserve`.
