---
'@kubb/core': patch
---

Inlining shared types and values into the files that import them is about 13% faster. The caches it reads on every name are now keyed by the text itself, not by a longer key built from it, so a long fragment is no longer copied and hashed on each lookup. The files it writes are the same.
