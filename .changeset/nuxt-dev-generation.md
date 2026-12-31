---
'unplugin-kubb': minor
---

The Nuxt module generates when `nuxt dev` starts, so `kubb generate` no longer has to run first. It now generates once before the builds of `nuxt build` and `nuxt dev` start, not in the client build.

A spec can be imported from Nitro code, such as `server/api`.

The module works with Nuxt 5 and Nitro 3, and `@nuxt/kit` 5 is in its peer range.
