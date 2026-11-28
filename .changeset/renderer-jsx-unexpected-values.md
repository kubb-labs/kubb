---
'@kubb/renderer-jsx': minor
---

Fail the render with `KUBB_RENDER_FAILED` when a component returns something the renderer cannot use, such as a Promise from an `async` component, a React element, or a plain object. Before, those values were dropped and the template's files went missing without an error. Text outside `<Code>` or `<Raw>` now reports the same code with a fix.
