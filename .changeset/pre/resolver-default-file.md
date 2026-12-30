---
'@kubb/kit': patch
---

Make `resolver.default.file()` ignore the `file.baseName` and `file.path` overrides of a resolver.

- Use `resolver.file()` for a file that follows the overrides.
