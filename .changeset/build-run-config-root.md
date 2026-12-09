---
"@kubb/studio": patch
---

Resolve a config's relative `root` from the runner's project folder in a Studio build run. The Docker runner starts in `/kubb/runner` while the project is in `/kubb/runner/data`, so a build looked for `input` in the wrong folder and failed with "Cannot read the file set as `input`".
