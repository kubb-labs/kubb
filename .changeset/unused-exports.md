---
'kubb': major
'@kubb/ast': major
'@kubb/kit': major
'@kubb/renderer-jsx': major
---

Remove nine exports that no official plugin uses. Kubb 5.45.8 and later mark them as deprecated.

- `<Jsx>` from `kubb/jsx`, and `createJsx` and the type `JsxNode` from `ast`: write the same string as plain text in `Function`, `Code`, or `Raw`, or use `createText`.
- `text.dedent`: leave it out. Kubb removes common leading whitespace when it prints a file.
- `createRenamer`, `Renamer`, and `BoundedMap` from `kubb/kit`, with the types `RenamerAssignOptions` and `RenamerEmits`: use your own code. A `Map` or `WeakMap` works with `memo`.
- `isExtensionManifest` and `manifestProblems` from `kubb/kit`: leave them out. `kubb add` and the registry check the manifest.
