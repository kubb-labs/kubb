---
'@kubb/studio': minor
---

The `kubb:diagnostic` event an agent sends to Kubb Studio now has a `position` with the spec file, line, and column, when the spec is a local file inside the project root. Kubb Studio can then show the same location as `kubb generate --reporter json`.
