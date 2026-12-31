---
'@kubb/kit': major
---

Remove `memo.create` from `kubb/kit`. `memo(store, key, compute)` is unchanged, and the store is now a plain `Map`, a `WeakMap`, or the new `BoundedMap`:

| Before                         | After                  |
| ------------------------------ | ---------------------- |
| `memo.create()`                | `new Map()`            |
| `memo.create({ weak: true })`  | `new WeakMap()`        |
| `memo.create({ max: 1000 })`   | `new BoundedMap(1000)` |
