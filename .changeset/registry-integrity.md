---
'@kubb/core': minor
'@kubb/cli': minor
---

`kubb add`, `kubb update`, and `kubb init` check each npm extension that the Kubb registry lists a tarball hash for before installing it, and stop with `KUBB_INTEGRITY_MISMATCH` when the project's package registry lists another hash. The package manager reads the hash, so Kubb never reads `.npmrc`. When the package manager cannot read the hash, they warn and install without the check. `RegistryArtifact` gets an optional `integrity`.
