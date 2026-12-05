---
'@kubb/cli': patch
'@kubb/core': patch
---

Print the plain summary in CI and pipes, and keep spinners, step lines, and the banner for interactive terminals.

- `kubb generate` and `kubb validate` print the same summary-first text for CI, a pipe, and an AI agent, without the banner, step lines, update notice, or streamed post-generate output. Scripts that read the output, or need every problem, should use `--reporter json`.
- A config without `cli` in `reporters` prints no summary, also for an AI agent.
- A `--check` without a readable `kubb-lock.json` now says why formatted files show as out of date, also when files changed.

```diff
- Parsing spec
- ✓ Generated 18 files · 54 unchanged
+ ✓ kubb generate · 18 files changed · +312 -47 · 466ms
```
