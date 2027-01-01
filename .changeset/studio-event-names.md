---
'@kubb/core': major
'@kubb/studio': minor
---

`@kubb/studio` exports the names of its own events as `studioEventName`.

- Use `studioEventName.connected` in place of `eventName.studioConnected`, and the same for `disconnected`, `requestDone`, and `message`. The event types, such as `studio:connected`, stay the same.
- `registerEventNames` and `Kubb.EventNameRegistry` are removed from `@kubb/core`. `eventName` holds only the events of a build.
- `run.emit()` only takes the `source` that fits the event, such as a `Config` for a `kubb:run:start`.
