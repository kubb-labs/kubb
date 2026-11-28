---
'@kubb/mcp': minor
---

Check the `inputPath` of `kubb_validate` and `kubb_generate` the same way.

- A local path must stay inside the working directory after symlinks resolve. `kubb_validate` used to read any path, such as `/etc/hosts`.
- A URL is fetched from public hosts only, so `localhost`, a private network address, or a cloud metadata address fails.
- A git input is refused.
