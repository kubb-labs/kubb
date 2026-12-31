---
'@kubb/core': major
---

The `Kubb` class is no longer exported. Create an instance with `createKubb`.

- Remove `new Kubb(config, options)`. Use `createKubb(config, options)`, which takes the same arguments.
- `instanceof Kubb` and `class extends Kubb` no longer work, since `Kubb` is not the class. `Kubb` is still exported as the type of what `createKubb` returns.
- `kubb.generate()`, `kubb.on()`, and `kubb.config` work as before.
- `Kubb.generate(configs, options)` works as before.

```diff [generate.ts]
- const kubb = new Kubb(config, { signal })
+ const kubb = createKubb(config, { signal })
  await kubb.generate()
```
