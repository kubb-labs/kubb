---
'@kubb/core': minor
---

Add `runCommand`, `CommandResult` and `RunCommandOptions`, and the `kubb:commands:start`, `kubb:command:start`, `kubb:command:line`, `kubb:command:end` and `kubb:commands:end` events for the commands that output passes spawn.

`runHook`, `HookResult`, `RunHookOptions`, the `KubbHook*Context` types and the `kubb:hooks:*` and `kubb:hook:*` events are deprecated and still work. Each old event fires right after its new one. Kubb v6 removes them.
