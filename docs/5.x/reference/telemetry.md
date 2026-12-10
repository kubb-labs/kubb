---
layout: doc
title: Telemetry - What Kubb sends and how to opt out
description: What anonymous usage data the Kubb CLI sends, when it sends it, the exact OTLP fields, and how to opt out with DO_NOT_TRACK or KUBB_DISABLE_TELEMETRY.
outline:
  - 2
  - 3
order: 6
navigation:
  title: Telemetry
  icon: i-iconoir-antenna
---

# Telemetry

The Kubb CLI sends anonymous data about each run: which command, which plugins and the shape of their options, how long it took, whether it succeeded, and the codes of the diagnostics it reported.

> [!IMPORTANT]
> Telemetry is on by default. Set `DO_NOT_TRACK` or `KUBB_DISABLE_TELEMETRY` to `1` or `true` to turn it off.

## When Kubb sends it

```mermaid
sequenceDiagram
  participant U as You
  participant C as Kubb CLI
  participant S as Sender process
  participant O as otlp.kubb.dev
  U->>C: kubb generate
  C-->>U: Notice on stderr
  C->>C: Run the command
  C->>S: Start detached, pass the payload
  C-->>U: Exit
  S->>O: POST /v1/traces
```

A detached process sends the request, so the CLI exits without waiting. The request fails silently after 5 seconds, so an offline machine never interrupts a run.

| Command         | Sends one event                                                                                             |
| --------------- | ----------------------------------------------------------------------------------------------------------- |
| `kubb generate` | Per run, once every config finishes, with the plugins of each. `--watch` sends one for its first build only |
| `kubb validate` | When validation finishes or fails                                                                           |
| `kubb studio`   | When the Studio command finishes or fails                                                                   |

Each command prints a telemetry notice to stderr when it starts. `--json` and runs by an AI coding agent such as Claude Code, Cursor, or Codex skip the notice, but telemetry stays on. `--help`, `-h`, `--version`, and `-v` print no notice and send no event.

## What is collected

Each event is an [OpenTelemetry OTLP](https://opentelemetry.io/docs/languages/sdk-configuration/otlp-exporter/) trace with one span, sent as JSON to `https://otlp.kubb.dev/v1/traces`. The span carries the command as its name, the run's start and end times, an OK or error status, and random trace and span ids.

| Span attribute         | Value                                                                       | Example                                                                                                            |
| ---------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `kubb.command`         | The command                                                                 | `"generate"`                                                                                                       |
| `kubb.version`         | The Kubb CLI version                                                        | `"5.0.0"`                                                                                                          |
| `kubb.node_version`    | The Node.js major version                                                   | `"22"`                                                                                                             |
| `kubb.runtime`         | The JavaScript runtime                                                      | `"node"`, `"bun"`, `"deno"`                                                                                        |
| `kubb.runtime_version` | The runtime major version                                                   | `"22"`                                                                                                             |
| `kubb.platform`        | The operating system                                                        | `"linux"`, `"darwin"`, `"win32"`                                                                                   |
| `kubb.ci`              | Whether the run is in CI                                                    | `true`                                                                                                             |
| `kubb.tty`             | Whether stdin is a terminal, which usually means a person typed the command | `true`                                                                                                             |
| `kubb.agent`           | The AI coding agent that ran the command, when Kubb detects one             | `"claude"`                                                                                                         |
| `kubb.files_created`   | Files generated. `0` outside `kubb generate`.                               | `47`                                                                                                               |
| `kubb.status`          | The outcome                                                                 | `"success"`, `"failed"`                                                                                            |
| `kubb.plugins`         | The plugin names, sorted                                                    | `["plugin-ts", "plugin-zod"]`                                                                                      |
| `kubb.plugin.<name>`   | `true` for each plugin, such as `kubb.plugin.plugin-ts`                     | `true`                                                                                                             |
| `kubb.plugin_options`  | Each plugin's `name` and the shape of its options as a JSON string          | `{ "name": "plugin-ts", "options": "{\"output\":{\"path\":\"string\",\"clean\":true},\"enumType\":\"asConst\"}" }` |

The run adds one `kubb.diagnostic` span event per code, severity, and plugin it reported. The event carries `kubb.diagnostic.code`, `kubb.diagnostic.severity`, `kubb.diagnostic.plugin` when a plugin reported it, and `kubb.diagnostic.count`. The message is never sent, because it can hold file paths or schema names.

The resource attributes are `service.name: "kubb"`, `service.version` (the Kubb version), and `telemetry.sdk.language: "nodejs"`. The request carries the headers `Kubb-Telemetry-Version: 1` and `Kubb-Telemetry-Source: kubb-cli`.

> [!WARNING]
> `kubb.plugin_options` holds the shape of the options, not their values. Booleans, numbers and enum-like strings keep their value. An enum-like string is one word of letters and digits, up to 32 characters, such as `asConst` or `camelcase`. Every other value becomes its type name: a string such as `output.path`, `baseURL`, or a `banner` becomes `"string"`, an array `"array"`, and a function `"function"`. A string under a key that names a secret, such as `token`, `password`, or `apiKey`, is always `"string"`. An object nested four or more levels deep becomes `"object"`. Object keys are sent as written, so an option object keyed by file paths or other names sends those keys.

## What is not collected

- The spec contents
- The input path, the project root, or the names of generated files
- Source code or generated code
- Diagnostic messages
- A user, machine, or project identifier

The one exception: object keys in `kubb.plugin_options` are sent as written.

Telemetry reads no credential files. It reads environment variables only to detect CI, an AI coding agent, and the opt-out.

## How to opt out

Set `DO_NOT_TRACK` or `KUBB_DISABLE_TELEMETRY` to `1` or `true`. Kubb then sends nothing and prints no notice.

The opt-out variables make the CLI's [security rules](/docs/5.x/reference/security) deny the telemetry host. A separate process sends the request, so `net.proxy` and `net.transport` do not apply to it.

```shell [Terminal]
DO_NOT_TRACK=1 kubb generate
```

`DO_NOT_TRACK` follows [Console Do Not Track](https://consoledonottrack.com/).
