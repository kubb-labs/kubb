---
'unplugin-kubb': patch
---

Fixes for the build tool plugins:

- The Nuxt module generates when `nuxt dev` starts, so `kubb generate` no longer has to run first. It generates once before the builds start, not in the client build.
- The Nuxt module loads an imported `*.openapi.yaml` spec in the server build, in Nitro code such as `server/api`, and in `nuxt dev`. Before, the import failed the server build with a parse error.
- The Nuxt module works with Nuxt 5 and Nitro 3, and `@nuxt/kit` 5 is in its peer range.
- The Nuxt module looks for `kubb.config.ts` from the root of the Nuxt app, not from the folder `nuxt` runs in. The new `cwd` option sets that folder for the other plugins.
- In watch mode, a change to a file an imported spec refers to with `$ref` reloads the module.
- A `kubb.config.ts` that failed to load is loaded again on the next build, so a fixed config no longer needs a restart.
- A failed generation reports `Generation failed`, not `Build Error` or `Build failed`.
- The Astro integration adds its plugin with `updateConfig`.
- `@rspack/core` is an optional peer dependency.
