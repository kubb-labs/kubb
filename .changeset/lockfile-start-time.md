---
'@kubb/core': patch
---

Skip a build that is up to date when its spec was saved in the same millisecond the last build started. Kubb generated again, because the file looked newer than that build.
