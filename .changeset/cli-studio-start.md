---
'@kubb/cli': minor
'@kubb/studio': minor
---

`kubb studio start` pairs first when needed and runs in the background, `--attach` keeps it in the terminal, and Studio can stop an agent.

```diff
- kubb studio connect
+ kubb studio start --attach
```

- `kubb studio start` prints the agent ID, so an MCP client can run it and pass the ID to `kubb_generate`.
- An agent that Studio stops exits and keeps its pairing. `AgentCloseCode.STOPPED` (4004) tells it so.
- `kubb studio connect` still works as a hidden alias, and `kubb studio` alone runs `start --attach`.
