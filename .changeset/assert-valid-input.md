---
'@kubb/core': minor
'@kubb/kit': minor
---

Add `assertValidInputNode` and `summarizeInputNode` to `kubb/kit`, to check the tree of an adapter and snapshot it.

```ts
const { node } = await adapterCustom().parse({ type: 'path', path: './spec.yaml' })

assertValidInputNode(node)
expect(summarizeInputNode(node)).toMatchSnapshot()
```
