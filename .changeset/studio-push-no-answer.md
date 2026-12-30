---
'@kubb/studio': patch
---

Say what went wrong when `kubb studio push` gets no answer from Studio.

- It reports `KUBB_INPUT_REQUEST_FAILED` with a fix. Before, it was `KUBB_UNKNOWN`, which asks you to report a crash.
- The message says that the push timed out, or names the network error.
