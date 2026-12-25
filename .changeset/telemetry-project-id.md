---
'@kubb/cli': patch
---

Telemetry changes:

- `kubb telemetry status`, `enable`, and `disable` turn telemetry on or off for a machine.
- `KUBB_TELEMETRY_DEBUG=1` prints the payload and sends nothing.
- The notice prints once per machine.
- New fields: `kubb.project_id` (a hash of the git `origin` remote, which is never sent), the CI provider, package manager, CPU architecture, operation and schema counts, and one `kubb.step` event per format, lint, or `postGenerate` command.
- Attributes follow the OpenTelemetry names, such as `process.runtime.name` and `os.type`. `kubb.errors` is now `kubb.error_codes`, and `kubb.version` and `kubb.node_version` are removed.
