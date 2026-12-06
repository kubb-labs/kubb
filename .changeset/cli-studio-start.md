---
'@kubb/cli': minor
'@kubb/studio': minor
---

`kubb studio start` and `kubb studio run` connect like `docker start` and `docker run`, pairing first when needed, and Studio can stop an agent.

```diff
- kubb studio connect
+ kubb studio run           # in this terminal; --detach for the background
+ kubb studio start         # in the background; --attach for this terminal
```

- `kubb studio start` prints the agent ID, so an MCP client can run it and pass the ID to `kubb_generate`.
- An agent that Studio stops exits and keeps its pairing. `AgentCloseCode.STOPPED` (4004) tells it so.
- `kubb studio connect` still works as a hidden alias, and `kubb studio` alone runs `run`.
