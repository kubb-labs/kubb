---
layout: doc
title: Telemetry - What Kubb sends and how to opt out
description: What anonymous usage data the Kubb CLI sends, when it sends it, the exact OTLP fields, how to see the payload, and how to opt out.
outline:
  - 2
  - 3
order: 6
navigation:
  title: Telemetry
  icon: i-iconoir-antenna
---

# Telemetry

The Kubb CLI sends anonymous usage data about each run.

## How to opt out

Telemetry is on by default. Turn it off for this machine with [`kubb telemetry disable`](/docs/6.x/reference/commands/telemetry):

```shell [Terminal]
kubb telemetry disable
```

In CI, or for one command, set `DO_NOT_TRACK` ([Console Do Not Track](https://consoledonottrack.com/)) or `KUBB_DISABLE_TELEMETRY` to `1` or `true`:

```shell [Terminal]
DO_NOT_TRACK=1 kubb generate
```

Either way, Kubb sends nothing and prints no notice.

## See what is sent

Set `KUBB_TELEMETRY_DEBUG=1` to print the payload to stderr. Kubb then sends nothing.

```shell [Terminal]
KUBB_TELEMETRY_DEBUG=1 kubb generate
```

## When Kubb sends it

| Command         | Sends one event                                                                               |
| --------------- | --------------------------------------------------------------------------------------------- |
| `kubb generate` | Per run, after every config or a failed config load. With `--watch`, only for the first build |
| `kubb validate` | When validation finishes or fails                                                             |
| `kubb studio`   | When the command finishes or fails, except `kubb studio list`                                 |

- The first command on a machine prints a notice to stderr. Kubb stores that in `~/.kubb/telemetry.json`, and stays quiet after.
- With `--json`, or under an AI coding agent, the event goes out without a notice.
- `--help`, `-h`, `--version`, `-v`, and `kubb telemetry` print no notice and send no event.
- A detached process sends the event, so the CLI does not wait. The request fails silently after 5 seconds, and never interrupts a run.

## What is collected

Each event is an [OpenTelemetry OTLP](https://opentelemetry.io/docs/languages/sdk-configuration/otlp-exporter/) trace, sent as JSON to `https://otlp.kubb.dev/v1/traces`. It has one span, named after the command, with start and end times, a status, and random ids.

### The run

| Attribute                                   | Value                                                                                |
| ------------------------------------------- | ------------------------------------------------------------------------------------ |
| `kubb.command`                              | The command, such as `"generate"`                                                    |
| `kubb.status`                               | `"success"` or `"failure"`                                                           |
| `process.runtime.name`                      | `"node"`, `"bun"`, or `"deno"`                                                       |
| `process.runtime.version`                   | The runtime's major version, such as `"24"`                                          |
| `os.type`                                   | The operating system, such as `"linux"`, `"darwin"`, or `"windows"`                  |
| `host.arch`                                 | The CPU architecture, such as `"amd64"` or `"arm64"`                                 |
| `process.interactive`                       | Whether stdin is a terminal, usually a person typing                                 |
| `kubb.ci`, `kubb.docker`                    | Whether the run is in CI, and in a Docker container                                  |
| `kubb.ci_name`                              | The CI provider, when known, such as `"GitHub Actions"`                              |
| `kubb.package_manager`                      | `"npm"`, `"pnpm"`, `"yarn"`, `"bun"`, or `"deno"`, when one started the CLI          |
| `kubb.package_manager_version`              | The package manager's major version, such as `"10"`                                  |
| `kubb.agent`                                | The AI coding agent, when known, such as `"claude-code"`                             |
| `kubb.file_count`                           | Files generated, `0` outside `kubb generate`                                         |
| `kubb.operation_count`, `kubb.schema_count` | Operations and schemas in the input, for `kubb generate` with at least one of either |
| `kubb.plugins`                              | The plugin names, when there are any, such as `"plugin-ts,plugin-zod"`               |
| `kubb.plugin_options`                       | Per plugin, `name` and the options shape as JSON, such as `{"enumType":"asConst"}`   |
| `kubb.error_codes`                          | The error codes, joined by a comma, when the run has errors                          |

The resource attributes are `service.name: "kubb"`, `service.version`, and `telemetry.sdk.language: "nodejs"`. The request headers are `Kubb-Telemetry-Version: 1` and `Kubb-Telemetry-Source: kubb-cli`.

### Diagnostics

The span has one `kubb.diagnostic` event per code, severity, and plugin:

| Attribute                          | Value                                                             |
| ---------------------------------- | ----------------------------------------------------------------- |
| `kubb.diagnostic.code`             | The diagnostic code                                               |
| `kubb.diagnostic.severity`         | The event's severity                                              |
| `kubb.diagnostic.plugin`           | The reporting plugin, when one reported it                        |
| `kubb.diagnostic.location.kind`    | What it points at: `schema`, `operation`, `document`, or `config` |
| `kubb.diagnostic.location.pointer` | The pointer's shape, such as `#/components/schemas/*`             |
| `kubb.diagnostic.cause_code`       | The wrapped error's Node.js code, such as `ENOENT`                |
| `error.type`                       | The wrapped error's built-in class, such as `TypeError`           |
| `kubb.diagnostic.count`            | How often it was reported                                         |

An event with a count above 1 takes its location, pointer, and error fields from the first report.

### Commands after the build

The span has one `kubb.step` event per format, lint, or `postGenerate` command:

| Attribute               | Value                                                                              |
| ----------------------- | ---------------------------------------------------------------------------------- |
| `kubb.step.name`        | `format`, `lint`, or `post_generate`                                               |
| `kubb.step.tool`        | The program, only when it is a known tool such as `prettier`, `biome`, or `eslint` |
| `kubb.step.status`      | `"success"` or `"failure"`                                                         |
| `kubb.step.duration_ms` | How long the command ran, in milliseconds                                          |
| `kubb.step.exit_code`   | The exit code, when the command ran to its end                                     |

### Plugin options and pointers {#masked-values}

Kubb sends the shape of the options in `kubb.plugin_options`, not every value:

| Option value                                                                      | Sent as                   |
| --------------------------------------------------------------------------------- | ------------------------- |
| A boolean or a number                                                             | The value                 |
| One word of letters and digits, up to 32 characters, such as `asConst` or `types` | The value                 |
| Any other string, such as `./gen`                                                 | `"string"`                |
| Any string under a secret-like key, such as `token` or `apiKey`                   | `"string"`                |
| An array or a function                                                            | `"array"` or `"function"` |
| An object nested four or more levels                                              | `"object"`                |

`kubb.diagnostic.location.pointer` keeps OpenAPI and JSON Schema keywords, and numbers up to four digits. Other segments become `*`, and a file or URL becomes `<file>`.

> [!WARNING]
> Some names that you choose are sent as written:
>
> - Plugin names, including those of your own plugins.
> - Object keys in the plugin options, such as a file path used as a key.
> - One-word strings in the plugin options, such as `output.path: 'types'`.
> - In a pointer, a schema named after a keyword, such as `default`.

## What is not collected

- The spec contents
- The input path, project root, or generated file names
- Source code or generated code
- Diagnostic and error messages, or stack traces
- A user, machine, or project identifier
- A `postGenerate` command, only the name of a known tool

Some [names that you choose](#masked-values) are still sent.

## What telemetry reads

Telemetry reads no credential files. On your machine, it:

- Reads `~/.kubb/telemetry.json`, or `telemetry.json` in `KUBB_HOME`, for the `kubb telemetry` setting.
- Checks whether `/.dockerenv` exists.
- Reads environment variables only to find that folder, and to detect CI, the package manager, an AI agent, debug mode, and the opt-out.
