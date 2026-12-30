---
'@kubb/kit': patch
---

Say that the `input` is a folder when it points at one.

```diff
- KUBB_ADAPTER_FAILED: adapter "oas" crashed: EISDIR: illegal operation on a directory, read
+ KUBB_INPUT_NOT_FOUND: The `input` is a folder, not a file: /app/specs
```
