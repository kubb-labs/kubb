---
'@kubb/adapter-oas': patch
---

Bundle external `$ref`s with `api-ref-bundler` 1.0.0, which fixes a prototype pollution bypass (CWE-1321).

- Resolves an absolute-path `$ref` to the file it names, so a file outside the allowed folders now reports `KUBB_ACCESS_REFUSED` instead of `KUBB_REF_NOT_FOUND`.
