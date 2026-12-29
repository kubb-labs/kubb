---
'@kubb/cli': patch
---

`kubb add`, `kubb update`, and `kubb init` also check the lockfile after installing an npm extension, and stop with `KUBB_INTEGRITY_MISMATCH` when it records another tarball hash than the one the Kubb registry reviewed. It reads `package-lock.json`, `pnpm-lock.yaml`, Yarn 1's `yarn.lock`, and `bun.lock`.
