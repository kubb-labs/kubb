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

The Kubb CLI sends anonymous usage data about each run.

## How to opt out

Telemetry is on by default. Set `DO_NOT_TRACK` ([Console Do Not Track](https://consoledonottrack.com/)) or `KUBB_DISABLE_TELEMETRY` to `1` or `true` to send nothing and print no notice.

```shell [Terminal]
DO_NOT_TRACK=1 kubb generate
```

The opt-out also makes the [security rules](/docs/5.x/reference/security) deny the telemetry host. `net.proxy` and `net.transport` do not apply to the sender process.

## When Kubb sends it

A detached process sends the event, so the CLI exits without waiting. The request fails silently after 5 seconds, never interrupting a run.

| Command         | Sends one event                                                                      |
| --------------- | ------------------------------------------------------------------------------------ |
| `kubb generate` | Per run, after every config, with each config's plugins. `--watch`: first build only |
|                 | Also when the config fails to load                                                   |
| `kubb validate` | When validation finishes or fails                                                    |
| `kubb studio`   | When the command finishes or fails                                                   |

Each command prints a notice to stderr at start, except with `--json` or under an AI coding agent, which still send. `--help`, `-h`, `--version`, and `-v` print no notice and send no event.

## What is collected

Each event is an [OpenTelemetry OTLP](https://opentelemetry.io/docs/languages/sdk-configuration/otlp-exporter/) trace with one span, sent as JSON to `https://otlp.kubb.dev/v1/traces`, named after the command, with start and end times, a status, and random ids.

| Attribute                                                            | Value                                                                              |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `kubb.command`                                                       | The command, such as `"generate"`                                                  |
| `kubb.version`                                                       | The Kubb CLI version                                                               |
| `kubb.node_version`                                                  | The Node.js major version, such as `"22"`                                          |
| `kubb.runtime`                                                       | `"node"`, `"bun"`, or `"deno"`                                                     |
| `kubb.runtime_version`                                               | The runtime major version                                                          |
| `kubb.platform`                                                      | Such as `"linux"`, `"darwin"`, or `"win32"`                                        |
| `kubb.ci`                                                            | Whether the run is in CI                                                           |
| `kubb.tty`                                                           | Whether stdin is a terminal, usually a person typing                               |
| `kubb.agent`                                                         | The detected AI coding agent, such as `"claude"`                                   |
| `kubb.files_created`                                                 | Files generated, `0` outside `kubb generate`                                       |
| `kubb.status`                                                        | `"success"` or `"failed"`                                                          |
| `kubb.plugins`                                                       | Sorted plugin names, such as `["plugin-ts", "plugin-zod"]`                         |
| `kubb.plugin.<name>`                                                 | `true` per plugin, such as `kubb.plugin.plugin-ts`                                 |
| `kubb.plugin_options`                                                | Per plugin, `name` and the options shape as JSON, such as `{"enumType":"asConst"}` |
| `kubb.errors`                                                        | Sorted codes of the error diagnostics, such as `["KUBB_REF_NOT_FOUND"]`            |
| `kubb.error.<code>`                                                  | `true` per error code, such as `kubb.error.KUBB_REF_NOT_FOUND`                     |
| **`kubb.diagnostic` span event, one per code, severity, and plugin** |                                                                                    |
| `kubb.diagnostic.code`                                               | The diagnostic code                                                                |
| `kubb.diagnostic.severity`                                           | The event's severity                                                               |
| `kubb.diagnostic.plugin`                                             | The reporting plugin, when one reported it                                         |
| `kubb.diagnostic.location`                                           | What it points at: `schema`, `operation`, `document`, or `config`                  |
| `kubb.diagnostic.pointer`                                            | The pointer's shape, such as `#/components/schemas/*`                              |
| `kubb.diagnostic.error_type`                                         | The class of the error it wraps, such as `TypeError`                               |
| `kubb.diagnostic.error_code`                                         | The code of the error it wraps, such as `ENOENT`                                   |
| `kubb.diagnostic.stack`                                              | The Kubb and Node.js frames of that error's stack                                  |
| `kubb.diagnostic.count`                                              | How often it was reported                                                          |

When a code is reported more than once, the first report supplies the location, pointer, and error fields.

The resource attributes are `service.name: "kubb"`, `service.version`, and `telemetry.sdk.language: "nodejs"`. The request headers are `Kubb-Telemetry-Version: 1` and `Kubb-Telemetry-Source: kubb-cli`.

> [!WARNING]
> `kubb.plugin_options` holds the options' shape. Booleans, numbers, and enum-like strings (one word of letters and digits, up to 32 characters, such as `asConst`) keep their value. Other values become their type name, so `output.path` becomes `"string"`, an array `"array"`, a function `"function"`, and an object nested four or more levels `"object"`. A string under a secret-like key, such as `token` or `apiKey`, is always `"string"`.

> [!WARNING]
> `kubb.diagnostic.pointer` holds the shape of a JSON pointer. OpenAPI and JSON Schema keywords and numbers keep their value. Every other segment, such as a schema name or a path, becomes `*`, and a file or URL before the `#` becomes `<file>`.
>
> `kubb.diagnostic.stack` holds up to eight frames. A frame inside `kubb` or an `@kubb/*` package keeps its function, file inside the package, line, and column, such as `resolveRef @kubb/adapter-oas/dist/index.js:120:11`. A Node.js internal keeps its `node:` location. Every other run of frames, such as your own code or another package, becomes `<external>`. The error message is left out.

## What is not collected

- The spec contents
- The input path, project root, or generated file names
- Source code or generated code
- Diagnostic and error messages, which can hold paths or schema names
- Stack frames outside Kubb and Node.js
- A user, machine, or project identifier

Object keys in `kubb.plugin_options` are the exception: they are sent as written, such as file paths used as keys.

Telemetry reads no credential files, and reads environment variables only to detect CI, an AI agent, and the opt-out.
