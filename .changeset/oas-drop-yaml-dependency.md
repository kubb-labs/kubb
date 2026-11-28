---
'@kubb/adapter-oas': patch
---

`js-yaml` now reports a YAML syntax error with its reason, line and column, such as `deficient indentation at line 4, column 1`. A spec with several YAML documents, or one only the `yaml` parser accepted, fails with `KUBB_INVALID_DOCUMENT`. The `yaml` dependency is gone.
