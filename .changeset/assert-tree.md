---
'@kubb/core': minor
'@kubb/kit': minor
---

Add `assertTree` and `snapshotTree` to `kubb/kit`, to check the tree of an adapter and snapshot it.

```ts
const { node } = await adapterCustom().parse({ type: 'path', path: './spec.yaml' })

assertTree(node)
expect(snapshotTree(node)).toMatchSnapshot()
```
