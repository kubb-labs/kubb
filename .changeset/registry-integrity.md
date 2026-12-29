---
'@kubb/core': minor
'@kubb/cli': minor
---

`kubb add`, `kubb update`, and `kubb init` check each npm extension against the tarball hash the Kubb registry reviewed before installing it, and stop with `KUBB_INTEGRITY_MISMATCH` when the project's package registry lists another hash. The package manager reads the hash, so Kubb never reads `.npmrc`. `RegistryArtifact` gets an optional `integrity`.
