---
'@kubb/studio': patch
---

Use specific diagnostic codes for expected Studio errors instead of `KUBB_UNKNOWN`: `KUBB_INSECURE_URL` for a refused Studio URL, `KUBB_STUDIO_PROTOCOL` for an incomplete Studio answer, `KUBB_SNAPSHOT_FAILED` for snapshot packaging errors, and `KUBB_STUDIO_COMMAND_REFUSED` for a command the agent refuses. Refusal messages stay the same, so Studio still matches on them.
