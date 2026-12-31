---
'@kubb/studio': patch
'@kubb/build': patch
---

The file fingerprints that `kubb studio build` and a Studio runner send are now the first 128 bits of the SHA-256 of each file, not 64 bits of its SHA-1. Two different files can no longer be made to share a fingerprint and show as unchanged. The first build after the upgrade lists every file as modified, because Studio compares it with fingerprints from the older version.
