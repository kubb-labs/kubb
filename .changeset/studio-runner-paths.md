---
'@kubb/studio': minor
---

Pair, connect and renew tokens only on Kubb Studio's current API, so the client never calls a deprecated path.

```diff
- POST /api/auth/device/code, POST /api/agent/token, POST /api/agent/token/refresh, GET /api/agent/socket
+ POST /api/device/code,      POST /api/device/token (grant_type=refresh_token for renewals), GET /api/me/socket
```

- Replaces `AGENT_SOCKET_PATH` with `SOCKET_PATH` and drops `PairingSession.tokenPath`.
- To upgrade, use a Kubb Studio that serves these paths. kubb.studio keeps the old ones for older clients.
