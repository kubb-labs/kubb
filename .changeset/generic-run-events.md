---
'@kubb/studio': minor
---

`@kubb/studio/protocol` has 10 event names for a run in place of one per hook: `kubb:start`, `kubb:step:start`, `kubb:step:progress`, `kubb:step:end`, `kubb:action:start`, `kubb:action:output`, `kubb:action:end`, `kubb:message`, `kubb:result`, and `kubb:diagnostic`. A step or an action names itself in its payload, so a new step needs no new event name.

This replaces the older events. A runner sends only the new names, so Kubb Studio must read them to show a run:

- The older names, such as `kubb:generation:start` and `kubb:format:start`, are gone.
- `data` is one object, not a list, and the envelope has no `version` field.
- The exports are named for Kubb, since the events describe every command: `GenerationEvent` is `KubbEvent`, `GenerationEventType` is `KubbEventType`, `GenerationEventPayloads` is `KubbEventPayloads`, and `generationEventTypes` is `kubbEventTypes`.

An event is built to take additions:

- `step` is an open list. A reader shows a step it does not know under the `label` the step sends.
- An action says what it is in `kind`: `plugin`, `command`, or a later one.
- `kubb:start` carries the runner's `kubbVersion`, an open `capabilities` list, and the `command` of the run, such as `generate`, `validate`, or `add`.
- `kubb:result` can carry its own `label` and `details`, and its `status` is an open list with `warning`, `planned`, and `canceled`.

The CLI also builds these events for `add`, `remove`, `update`, `validate`, and `studio build` and `push`. Nothing reads them yet: a later release sends them to a reader.
