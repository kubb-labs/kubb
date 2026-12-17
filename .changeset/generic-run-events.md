---
'@kubb/studio': minor
---

`@kubb/studio/protocol` has 10 event names for a run in place of one per step: `kubb:start`, `kubb:step:start`, `kubb:step:progress`, `kubb:step:end`, `kubb:action:start`, `kubb:action:line`, `kubb:action:end`, `kubb:message`, `kubb:result`, and the unchanged `kubb:diagnostic`. A step or an action names itself in its payload, so a new step needs no new event name.

The older names, such as `kubb:generation:start` and `kubb:format:start`, are deprecated and keep working until Kubb v6. `createTimeline` reads both, and `upgradeEvent` turns an older event into its newer form. `kubbEventTypes` lists both, so a reader that uses it as an allowlist keeps working, and `currentKubbEventTypes` lists the 10 newer names alone. A runner still sends the older names, so a Kubb Studio on an older `@kubb/studio` shows its runs.

A newer event is built to take additions without a new version:

- `data` is one object, not a list.
- `step` is an open list. A reader shows a step it does not know under the `label` the step sends.
- An action says what it is in `kind`: `plugin`, `command`, or a later one.
- `kubb:start` carries the runner's `kubbVersion` and an open `capabilities` list.
- `kubb:start` names the `command` of the run, such as `generate`, `validate`, or `add`, so the same events describe any command.
- `kubb:result` can carry its own `label` and `details`, and its `status` is an open list with `warning`, `planned`, and `canceled`.

The event exports are named for Kubb, since the events describe every command: `GenerationEvent` is `KubbEvent`, `GenerationEventType` is `KubbEventType`, `GenerationEventPayloads` is `KubbEventPayloads`, and `generationEventTypes` is `kubbEventTypes`. The older export names are gone, so rename the imports.
