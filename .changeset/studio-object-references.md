---
'@kubb/studio': patch
'@kubb/cli': patch
---

A command, event, or result of the Studio connection now names another resource as an object. The earlier names are gone, so an agent on this release needs a Kubb Studio that sends the new ones.

- A run is `run.id` in `GenerateInput`, `ReadFilesInput`, `ReadInputInput`, `GenerationEvent`, and `DiskOutput`, where it was `runId`.
- `AgentConnectInfo` has `agent.slug` and `organization.slug`, where it had `agentSlug` and `organizationSlug`. The `studio:connected` hook gets the new names.
- `PairingResult` has `organization.slug` next to `agent`, where it had `agent.organizationSlug`.
- `AgentMessage.STUDIO_OUTDATED` is removed. A request that names no `run.id` is refused with `AgentMessage.RUN_REQUIRED`.

`baseId` in the snapshot metadata and the credentials `kubb studio` stores stay as they are.
