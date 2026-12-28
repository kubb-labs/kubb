---
'@kubb/core': minor
'@kubb/kit': minor
---

Add `assertTree` and `snapshotTree` to `kubb/kit`, to test the tree of an adapter.

```ts
assertTree(node)
expect(snapshotTree(node)).toMatchSnapshot()
```
