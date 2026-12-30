---
'@kubb/studio': major
---

Return `{ events, closed }` from `connectRunner()` and `serveRunner()`, with the build and the connection in one stream.

- Rename `studio:command` to `studio:request:done`. Its `command` is now `request`, and `failed` is now a `status`.
- Merge `studio:warn` and `studio:error` into `studio:message` with a `level`. They are events, not hooks.
- Remove the `debug` option, and `studioVersion` from `studio:connected`. Read `versions.studio`.
- Loading the package adds its event names to `eventName` from `@kubb/core`, such as `eventName.studioConnected`.
- Kubb Studio still reads the events of a Kubb 5 runner.
- To upgrade, read `events` where you had a `studio:*` listener, and await `closed`.

```diff [runner.ts]
- await connectRunner({ ...options, hooks })
+ const { events, closed } = connectRunner(options)
```
