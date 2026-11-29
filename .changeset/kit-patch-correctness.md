---
'@kubb/kit': patch
---

Kit filter and file name fixes:

- An operation-based `include` now runs after macros, so retagged operations keep their schemas.
- The `Operation` file suffix follows the active resolver's schema file names, including custom `file.name`.
