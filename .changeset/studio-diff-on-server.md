---
'@kubb/studio': patch
---

Remove `readDiff` from the agent. Kubb Studio now reads both versions of a file with `readFiles` and builds the diff itself, so the agent no longer needs the `diff` package.
