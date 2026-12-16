---
"@kubb/cli": patch
"kubb": patch
---

`kubb generate` exits in a few milliseconds when nothing changed since the last up-to-date run. It compares the size and modification time of the config, the spec, `kubb-lock.json`, and the generated files, and loads the config and plugins only when one changed. Pass `--force` to generate anyway.
