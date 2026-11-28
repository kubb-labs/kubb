---
'@kubb/core': patch
---

Speed up shared schema detection when many schemas lose their shared refs in a chain. Each drop now re-checks only the schemas that reference it, instead of a full pass over every schema. The result does not change.
