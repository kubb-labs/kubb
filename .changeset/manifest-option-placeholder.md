---
'@kubb/core': patch
'@kubb/adapter-oas': patch
---

Add `placeholder` and `multiline` to the option entries of `kubb-extension.json`.

- `placeholder` is an example that Kubb Studio shows in an empty `text`, `number`, or `list` field.
- `multiline` gives a `text` option a field for several lines, such as a file banner.

```diff
-  { "key": "banner", "path": ["output", "banner"], "label": "Banner", "type": "text" }
+  { "key": "banner", "path": ["output", "banner"], "label": "Banner", "type": "text", "placeholder": "/* eslint-disable */", "multiline": true }
```
