---
'@kubb/core': major
---

Remove four hooks that only framed other hooks.

- Remove `kubb:setup:start` and `kubb:setup:end`. `kubb:generation:start` fires before setup, and `kubb:build:start` fires after it.
- Remove `kubb:lifecycle:start`, `kubb:lifecycle:end`, and the `KubbLifecycleStartContext` type. Only the CLI fired them.
- To upgrade, move a listener to `kubb:generation:start` or `kubb:generation:end`. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#run-a-build-from-code).
