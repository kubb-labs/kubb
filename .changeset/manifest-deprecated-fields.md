---
'@kubb/core': patch
---

Mark `provides`, `requires`, and `media` in `kubb-extension.json` as deprecated, since Kubb v6 ignores them.

- Editors show the fields as deprecated through the JSON Schema. They keep working in v5.
- Use `dependencies` for an extension that must be in the config, and `optionalDependencies` when any one of several is enough.
