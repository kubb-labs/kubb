---
'@kubb/cli': minor
'@kubb/studio': minor
---

Add `kubb studio push [spec] --runner <runner>`. It sends an OpenAPI document to a connected Kubb Studio runner, which saves it as its input and generates. `--runner` takes the runner ID or slug. Without a spec path, the command sends the `input` of `kubb.config.ts`. It needs an organization `api` key with `runner:push` in `KUBB_TOKEN`, and a runner started with `--allow-input-edit`. `@kubb/studio` exports `pushInput` for the same call.
