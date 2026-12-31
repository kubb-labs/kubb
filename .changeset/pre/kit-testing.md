---
'@kubb/kit': minor
kubb: minor
---

Add `renderTemplate` in `kubb/kit/testing`, which renders one template in a test without a spec file. It works in any test runner.

```ts
const { files } = await renderTemplate(schemaTemplate, { schemas: [pet], resolver })
```
