---
'@kubb/studio': patch
---

Kubb Studio sets an adapter option, such as `integerType`, in a `kubb.config.ts` that sets no `adapter`:

```diff
  export default defineConfig({
    input: './petstore.yaml',
+   adapter: adapterOas({ integerType: 'number' }),
  })
```
