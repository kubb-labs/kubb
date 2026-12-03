---
'@kubb/studio': minor
'@kubb/cli': patch
---

Breaking for the Studio connection: `jobId` is now `runId` in every command, event and result of `@kubb/studio`, and `AgentMessage.JOB_REQUIRED` is now `AgentMessage.RUN_REQUIRED`. Upgrade Kubb Studio and its agents together. An agent no longer finds the generations an earlier version kept on disk, and removes their files. A Studio that still sends `jobId` is told that it is older than the agent. `kubb studio` now says run where it said job, such as `Ready for runs`.
