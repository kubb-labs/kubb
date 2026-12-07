---
'@kubb/studio': minor
'@kubb/cli': minor
'@kubb/core': patch
---

Kubb Studio now calls an agent a runner, so `@kubb/studio`, `kubb studio`, and the docs use runner too.

```diff
- connectAgent, serveAgent, pairAgent, renewAgentToken, generateAgentKey
+ connectRunner, serveRunner, pairRunner, renewRunnerToken, generateRunnerKey
- InvalidAgentTokenError, IncompatibleAgentError, AgentPermission, AgentConnectInfo, AgentApi
+ InvalidRunnerTokenError, IncompatibleRunnerError, RunnerPermission, RunnerConnectInfo, RunnerApi
- KUBB_AGENT_MAX_GENERATIONS, KUBB_AGENT_MAX_GENERATIONS_MB
+ KUBB_RUNNER_MAX_GENERATIONS, KUBB_RUNNER_MAX_GENERATIONS_MB
```

- Every other `Agent*` export of `@kubb/studio` and `@kubb/studio/protocol` is now `Runner*`, such as `RunnerMessage`, `RunnerCloseCode`, and `RUNNER_INSTANCE_HEADER`.
- The client reads and sends `runner` where it used `agent`: the pairing response, the connect info, the reported versions, and the snapshot response. The `studio:connected` hook reports `versions.runner`.
- `kubb studio snapshot --json` prints `runnerUrl` instead of `agentUrl`.
- The MCP tools are `kubb_pair_runner`, `kubb_list_runners`, `kubb_start_runner`, and `kubb_stop_runner`.
- To upgrade, use a Kubb Studio that speaks the runner protocol, rename the environment variables, and run `kubb studio pair` again in each project.
