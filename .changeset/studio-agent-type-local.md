---
'@kubb/studio': minor
'@kubb/cli': patch
---

Rename the agent type `cli` to `local`, the name Kubb Studio now uses for an agent on your own machine.

```diff
- pairAgent({ type: 'cli', ... })
+ pairAgent({ type: 'local', ... })
```
