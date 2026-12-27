---
'@kubb/core': minor
'@kubb/kit': minor
---

Add `assertValidInput` to `kubb/kit`, so an adapter's tests catch a tree that plugins cannot read.

- Throws `KUBB_INVALID_INPUT_NODE` and lists the first 20 problems, such as a ref to a missing schema.

```ts
const { node } = await adapterCustom().parse({ type: 'path', path: './spec.yaml' })

assertValidInput(node)
```
