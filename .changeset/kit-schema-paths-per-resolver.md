---
'@kubb/kit': patch
---

Cache the schema file paths for the `Operation` suffix check per resolver. A resolver passed to `from()` no longer reuses the paths that the plugin's own resolver named, or the other way around.
