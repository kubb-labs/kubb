---
'@kubb/studio': patch
---

Pair through Kubb Studio's `/api/agent/pair` routes, and fall back to the old paths on a Studio that does not have them yet.

```diff
- POST /api/auth/device/code, POST /api/agent/token
+ POST /api/agent/pair/code,  POST /api/agent/pair/token
```
