---
'@kubb/core': minor
---

Add `blueprint` to `kubb-extension.json` and `ExtensionManifest`. It records how an extension is built and tested from hand-written files: the `input`, the `plugins` and their options, the `fixtures` the extension must generate, a `holdout` operation with no fixture, the `rules` the fixtures cannot show, and `cases`, whole builds whose output is compared with a folder of expected files. Kubb ignores it, so `isExtensionManifest` does not check it. The JSON Schema checks its keys and paths.
