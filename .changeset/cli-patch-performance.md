---
'@kubb/cli': patch
---

Lighter `kubb studio` logging, telemetry, and docs:

- Writing the `kubb studio` worker log no longer blocks the connection or a generation.
- A full worker log rotates to `worker.log.1`.
- `kubb generate` sends one telemetry event per run, and `--watch` sends one for its first build.
- The README lists every command and flag. Use `--verbose`, not `-v`, for verbose output.
