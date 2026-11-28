---
'@kubb/studio': patch
---

Follow symlinks when checking that a path from Kubb Studio stays inside the project. A file input that Studio saves, and the spec file whose text goes into the code index, are refused when a symlink in the project leads outside it.
