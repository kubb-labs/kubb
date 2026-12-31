---
'unplugin-kubb': minor
---

The Vite plugin, the Astro integration, and the Nuxt module generate when the dev server starts, so `kubb generate` no longer has to run first. The Nuxt module now generates once before the builds of `nuxt build` and `nuxt dev` start, not in the client build.

A spec can be imported from Nitro code, such as `server/api`.

The module works with Nuxt 5 and Nitro 3, and `@nuxt/kit` 5 is in its peer range.
