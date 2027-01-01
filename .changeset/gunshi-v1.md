---
'@kubb/cli': minor
'@kubb/core': patch
'@kubb/studio': minor
---

Upgrade the CLI to gunshi 1.0, and print results as JSON for scripts and AI coding agents.

- `kubb generate`, `kubb validate`, `kubb telemetry`, and `kubb studio list` take `--json`, which prints the result as one JSON document on stdout. `--help --json` and `--version --json` work on every command except `kubb studio build` and `kubb studio push`, which keep their own `--json`.
- With `--json`, an argument error is one line of JSON on stderr, with the `reason`, the wrong `field`, and the help command to run `next`. A command without `--json` support answers `json_not_supported`.
- An argument error now ends with the help command of the command it belongs to, such as `kubb validate --help`.
- `kubb telemetry` reports an unknown action as an argument error.
- `kubb add` and `kubb remove` without ids ask an AI coding agent for ids in place of opening the list, also in a terminal.
- `kubb studio --url <url>` no longer needs `routeStudioFlags`, which `@kubb/studio/cli` no longer exports.
