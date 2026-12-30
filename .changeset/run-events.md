---
'@kubb/core': minor
'@kubb/build': minor
---

Add `events` and `cancel()` to `Kubb.generate(configs)`, so your code can follow a build and stop it.

- Each of the 10 events is plain JSON. A slow or failing reader never slows down or fails the build.
- `createRun()` makes a run of your own. Send your own events with `run.emit()`, and pass it to `Kubb.generate(configs, { run })` or `createBuild({ run })`.
- The JSON Schema is in `@kubb/core/schemas/kubb-event.json`, and recorded runs are in `@kubb/core/fixtures`.

```ts [generate.ts]
const run = Kubb.generate(configs)
const reporting = report(run.events).catch(console.error)
for await (const { success } of run) if (!success) process.exitCode = 1
await reporting
```
