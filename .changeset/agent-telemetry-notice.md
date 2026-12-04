---
'@kubb/cli': patch
---

Skip the telemetry notice when an AI coding agent, such as Claude Code, Cursor, or Codex, runs a command. Agents read stderr too, so the notice was two extra lines on every run. Telemetry stays on, and `KUBB_DISABLE_TELEMETRY=1` still turns it off.
