---
'@kubb/core': minor
---

Add `blueprint` to `kubb-extension.json` and `ExtensionManifest`. It records how an extension is built from hand-written fixtures: the `input`, the `plugins` and their options, the `fixtures` the extension must generate, a `holdout` operation with no fixture, and the `rules` the fixtures cannot show. Kubb ignores it, so `isExtensionManifest` does not check it. The JSON Schema checks its keys and paths.
