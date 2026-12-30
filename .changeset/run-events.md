---
'@kubb/core': minor
'@kubb/build': minor
---

Add `events` and `cancel()` to `Kubb.generate(configs)`, so your code can follow a build and stop it.

- Each of the 10 events is plain JSON. A slow or failing reader never slows down or fails the build.
- A done event has a `status`, `success` or `failed`. The error is typed for a failed one only.
- `eventName` holds the name of each event, such as `eventName.stepDone`. A package adds its own with `registerEventNames()`.
- `createRun()` makes a run of your own. Send your own events with `run.emit()`, and pass it to `Kubb.generate(configs, { run })` or `createBuild({ run })`.

```ts [generate.ts]
const run = Kubb.generate(configs)
const reporting = report(run.events).catch(console.error)
for await (const { success } of run) if (!success) process.exitCode = 1
await reporting
```
