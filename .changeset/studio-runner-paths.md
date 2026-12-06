---
'@kubb/studio': patch
---

Connect at `/api/me/socket` and renew the token with the `refresh_token` grant, falling back to the old paths on an older Studio.

- Adds `SOCKET_PATH` and marks `AGENT_SOCKET_PATH` as deprecated.
