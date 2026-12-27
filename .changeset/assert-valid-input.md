---
'@kubb/core': minor
'@kubb/kit': minor
---

Add `assertValidInput` and `summarizeInput` to `kubb/kit` to test the tree of an adapter.

- `assertValidInput` throws `KUBB_INVALID_INPUT_NODE` and lists the first 20 problems, such as a ref to a missing schema.
- `summarizeInput` turns the tree into a short plain object for a snapshot.

```ts
const { node } = await adapterCustom().parse({ type: 'path', path: './spec.yaml' })

assertValidInput(node)
expect(summarizeInput(node)).toMatchSnapshot()
```
