---
'@kubb/studio': minor
---

`@kubb/studio/protocol` has 10 event names for a run in place of one per step: `kubb:step:start`, `kubb:step:progress`, `kubb:step:end`, `kubb:action:start`, `kubb:action:line`, `kubb:action:end`, `kubb:message`, `kubb:result`, and the unchanged `kubb:generation:start` and `kubb:diagnostic`. A step or an action names itself in its payload, so a new step needs no new event name.

The older names, such as `kubb:format:start` and `kubb:info`, are deprecated and keep working until Kubb v6. `createTimeline` reads both, and `upgradeEvent` turns an older event into its newer form. A runner still sends the older names, so a Kubb Studio on an older `@kubb/studio` shows its runs.
