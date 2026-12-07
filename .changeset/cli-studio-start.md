---
'@kubb/cli': minor
'@kubb/studio': minor
---

`kubb studio start` and `kubb studio run` connect like `docker start` and `docker run`, pairing first when needed, and Studio can stop a runner.

```diff
- kubb studio connect
+ kubb studio run           # in this terminal; --detach for the background
+ kubb studio start         # in the background; --attach for this terminal
```

- `kubb studio start` prints the runner ID, so an MCP client can run it and pass the ID to `kubb_generate`.
- A runner that Studio stops exits and keeps its pairing. `RunnerCloseCode.STOPPED` (4004) tells it so.
- `kubb studio connect` still works as a hidden alias, and `kubb studio` alone runs `run`.
