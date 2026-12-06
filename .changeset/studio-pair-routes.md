---
'@kubb/studio': patch
---

Pair through Kubb Studio's `/api/device` routes, and fall back to the old paths on a Studio that does not have them yet.

```diff
- POST /api/auth/device/code, POST /api/agent/token
+ POST /api/device/code,      POST /api/device/token
```
