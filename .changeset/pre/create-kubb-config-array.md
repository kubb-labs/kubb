---
'@kubb/core': major
'kubb': minor
---

`createKubb` takes one config or an array of them, and is the one way to run Kubb from code.

- Remove `Kubb.generate` and the `GenerateRun` type. `@kubb/core` exports `Kubb` as a type only, so replace `new Kubb(config)` too.
- Read `events` and call `cancel()` on the instance, for one config and for an array.
- `createKubb` from `kubb` adds the `defineConfig` defaults. To run plugins without an adapter, import it from `@kubb/core`.

```diff
- for await (const { success } of Kubb.generate(configs, { signal, only: 0 })) {}
+ import { createKubb } from 'kubb'
+ for await (const { success } of createKubb(configs, { signal }).generate({ only: 0 })) {}
```
