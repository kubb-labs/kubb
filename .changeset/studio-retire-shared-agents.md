---
'@kubb/studio': minor
---

Remove the shared `sandbox` and `global` agent kinds. Kubb Studio now runs its free sandbox in the browser, and a hosted agent is always `managed`.

- `AgentType` is `'user' | 'local' | 'ci' | 'managed'`, and `PairingAgentType` is `'local' | 'user'`.
- `AgentConnectInfo` has no `sandbox` flag. Studio's `managed` flag is the only one that lets it send the spec.
- An agent keeps every generation in its project cache until the `KUBB_AGENT_MAX_GENERATIONS` caps push it out. The 15-minute lifetime of sandbox output is gone.
- `AgentMessage.SANDBOX_INPUT_ONLY` is removed.
- Add `serveAgent`, which serves the agent's commands to one local peer over a transport, with no pairing, token or reconnect. `lineTransport` carries it over a byte stream such as a socket or stdin and stdout.
