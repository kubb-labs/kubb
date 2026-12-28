---
'@kubb/core': patch
---

Check every field of `kubb-extension.json` by the rules of its JSON Schema.

- Skip a manifest with an empty `displayName`, an `icon` that is not an object, or a link without HTTPS.
- Keep ignoring unknown keys in an option, so a new field does not break older versions.
