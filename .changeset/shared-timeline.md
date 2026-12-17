---
'@kubb/cli': minor
'@kubb/studio': minor
'@kubb/core': minor
---

`kubb generate` and Kubb Studio show a run the same way, as steps of one shared timeline. While a step runs, the spinner shows its count, and the live plugin table and file progress bar are gone. `@kubb/studio/protocol` exports `createTimeline`.

**Breaking:** the deprecated `kubb:hooks:*` and `kubb:hook:*` events are removed. Listen to `kubb:commands:*` and `kubb:command:*`, which carry the same payloads.
