---
'@kubb/cli': minor
---

`kubb studio build` prints two install commands: `Use` for the build's version, such as `npm i https://kubb.studio/packages/@acme/api/-/api-1.2.0.tgz`, and `Latest` for the latest build of the package. The `--json` output adds `versionUrl` next to `url`. A build without a name or a version prints one command. The CLI builds the version URL itself, so it needs a Kubb Studio that serves `/packages/{name}/-/{name}-{version}.tgz`.
