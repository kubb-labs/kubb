---
'@kubb/studio': patch
---

Record kept generations one at a time, so a generation that starts while the agent is still reading the initial output no longer loses an index entry and leaves its files on disk outside the count and size budget.
