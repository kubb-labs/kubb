---
'@kubb/adapter-oas': patch
'@kubb/ast': patch
'@kubb/parser-ts': patch
'@kubb/parser-md': patch
---

Warn at the pointer of a `null` schema instead of throwing, and keep enums with other values apart.

- A `$ref` outside the folder or origin of the input warns when `security` is not set.
- A remote document or `$ref` larger than 256 MB fails with `KUBB_INPUT_REQUEST_FAILED`.

```diff
- export type SUV = Vehicle & { type?: TypeEnumKey } // 'Sedan'
+ export type SUV = Vehicle & { type?: 'SUV' }
```
