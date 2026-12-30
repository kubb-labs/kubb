---
'@kubb/studio': major
---

Return `{ events, closed }` from `connectRunner()` and `serveRunner()`, with the build and the connection in one stream.

- Rename `studio:command` to `studio:request:done`, and merge `studio:warn` and `studio:error` into `studio:message`.
- Merge `studio:reconnecting` into `studio:disconnected`, and remove the `debug` option.
- To upgrade, read `events` where you had a `studio:*` listener, and await `closed`. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#hooks).

```diff [runner.ts]
- await connectRunner({ ...options, hooks })
+ const { events, closed } = connectRunner(options)
```
