---
'@kubb/cli': minor
---

`kubb studio build` reads `KUBB_BUILD_PATH`, a folder to load `@kubb/build` from when the project has none installed. The Kubb GitHub Action uses it to install `@kubb/build` itself, so a project no longer needs it as a devDependency for CI builds.
