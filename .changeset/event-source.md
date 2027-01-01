---
'@kubb/core': major
'@kubb/studio': patch
'unplugin-kubb': patch
---

Read the object an event was made from with `event.source`, such as the `Config` of a `kubb:run:start`.

- `getEventSource` is removed from `@kubb/core`. Use `event.source`.
- `run.events` and `kubb.events` yield a `RunEvent`, which is a `KubbEvent` with `source`. JSON, copies, and Kubb Studio never get `source`.
