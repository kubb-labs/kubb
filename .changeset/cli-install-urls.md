---
'@kubb/cli': minor
---

`kubb studio build` prints two install commands: `Use` for the build's version, such as `npm i https://kubb.studio/packages/@acme/api/-/api-1.2.0.tgz`, and `Latest` for the latest release of the package. The `--json` output adds `versionUrl` next to `url`. A pull request preview, whose `url` is already its version URL, and a build without a name or a version print one command. The CLI builds the version URL itself, so it needs a Kubb Studio that serves `/packages/{name}/-/{name}-{version}.tgz`.
