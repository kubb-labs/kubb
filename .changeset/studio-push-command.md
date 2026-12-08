---
'@kubb/cli': minor
'@kubb/studio': minor
---

Add `kubb studio push [spec] --id <runner>`, which pushes an OpenAPI document to a connected Kubb Studio runner. The runner saves it as its input and generates right away. `--id` takes the runner ID or its slug, and without a spec path the command sends the `input` of `kubb.config.ts`. It needs an organization `api` key that holds `runner:input` in `KUBB_TOKEN`, and a runner started with `--allow-config-edit --allow-save-input`. `@kubb/studio` exports `pushInput` for the same call.
