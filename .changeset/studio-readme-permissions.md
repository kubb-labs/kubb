---
'@kubb/studio': patch
---

Fix the README permissions table. Without `allowWrite`, the agent writes the output to a temporary folder, not to memory. The table now also lists `allowInstall`, `allowUpdate`, `allowRemove`, and `allowSaveInput`.
