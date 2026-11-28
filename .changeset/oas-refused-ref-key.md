---
'@kubb/adapter-oas': patch
---

Match a refused external `$ref` by its exact path instead of searching the bundler's error text. A missing file whose path starts with a refused path is now reported as not found, with the right help text.
