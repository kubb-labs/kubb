---
'@kubb/studio': minor
'@kubb/cli': patch
---

A command, event, or result of the Studio connection now names another resource as an object. The earlier names keep working and are deprecated, so a Kubb Studio and an agent of different versions still generate together.

- A run is `run.id` in `GenerateInput`, `ReadFilesInput`, `ReadInputInput`, `GenerationEvent`, and `DiskOutput`. The agent still reads `runId` and `jobId` from a request, and sends both next to `run.id` in an event and an output set. `runRef(id)` writes all three names and `runIdOf(value)` reads whichever is there.
- `AgentConnectInfo` has `agent.slug` and `organization.slug`. The agent reads `agentSlug` and `organizationSlug` from an older Studio, and the `studio:connected` hook gets the new names either way.
- `PairingResult` has `organization.slug` next to `agent`, where it had `agent.organizationSlug`. An older Studio's `agent.organizationSlug` is still read.
- `AgentMessage.STUDIO_OUTDATED` is deprecated: no request is refused with it anymore.

`baseId` in the snapshot metadata and the credentials `kubb studio` stores stay as they are.
