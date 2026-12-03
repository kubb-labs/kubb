---
'@kubb/studio': minor
---

Breaking for the Studio connection: `jobId` is now `runId` in every command, event and result of `@kubb/studio`, and `AgentMessage.JOB_REQUIRED` is now `AgentMessage.RUN_REQUIRED`. Upgrade Kubb Studio and its agents together. An agent no longer finds the generations an earlier version kept on disk, so delete `node_modules/.cache/kubb` after the upgrade to free that space.
