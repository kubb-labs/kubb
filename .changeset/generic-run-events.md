---
'@kubb/studio': minor
---

Run events use 10 names in place of one per hook: `kubb:start`, `kubb:step:*`, `kubb:action:*`, `kubb:message`, `kubb:diagnostic`, and `kubb:result`. A step or action names itself in its payload, so a new step needs no new name.

Breaking for readers of `@kubb/studio/protocol`:

- The older names, such as `kubb:generation:start`, are gone.
- `data` is one object, not a list.
- `GenerationEvent*` exports are now `KubbEvent*`, and `generationEventTypes` is `kubbEventTypes`.
