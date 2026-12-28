---
'@kubb/renderer-jsx': patch
'@kubb/kit': patch
'@kubb/core': patch
---

Templates return JSX or files. Custom renderers are deprecated and work until v6.

- Add `renderJsx(element)`, which returns the files. It replaces `jsxRenderer`.
- Deprecate `defineRenderer`, `createRenderer`, `Renderer`, `RendererFactory`, and `renderer` in `ctx.dispatch()`.
- Write the import of a generated file as a relative path in a template that returns a `FileNode`.

```diff
- const renderer = jsxRenderer()
- await renderer.render(<File {...file} />)
- const files = renderer.files
+ const files = renderJsx(<File {...file} />)
```
