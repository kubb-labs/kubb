---
'@kubb/adapter-oas': patch
---

Drop the `yaml` dependency. `js-yaml` now reports a YAML syntax error itself, with its reason and the line and column, such as `deficient indentation at line 4, column 1`. A spec file with several YAML documents fails with `KUBB_INVALID_DOCUMENT`.

A spec that only the `yaml` parser accepted now fails with `KUBB_INVALID_DOCUMENT`.
