---
'@kubb/core': major
---

Tighten `kubb-extension.json`:

- Check that `compatibility.kubb` and `compatibility.node` are semver ranges. A value such as `latest` now makes the manifest invalid. Before, `kubb add` refused the extension on every Kubb version.
- Remove `media`, which nothing showed, from the manifest and from an extension's `meta`. Kubb ignores it in an existing manifest.
