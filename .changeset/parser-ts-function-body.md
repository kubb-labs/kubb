---
'@kubb/parser-ts': patch
---

Speed up inlining on large specs by reading a function's body as statements inside a function, where `return` is allowed. Before, each client body failed to parse and was parsed four more times before falling back, so a 1,200-operation spec spent 4,800 extra parses. The generated output does not change.
