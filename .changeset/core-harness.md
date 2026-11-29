---
'@kubb/core': minor
'@kubb/kit': minor
---

Add `createHarness`, which reads local files and URLs only when the `security` rules of a run allow them.

- Always refuses secret files such as `.env` and keys with `KUBB_REF_REFUSED`.
- Refuses files outside the project and hosts that are not public, unless the set for the kind of run allows them.
- Takes a custom `Transport`, such as one on axios, in place of the default `nodeTransport`.

```ts
const harness = createHarness({ root, security: { default: { net: { allow: ['specs.corp.internal'] } } } }, { kind: 'ci' })
const response = await harness.fetch('https://specs.corp.internal/openapi.yaml')
```
