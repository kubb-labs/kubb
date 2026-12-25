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

| Command         | Sends one event                                                                  |
| --------------- | -------------------------------------------------------------------------------- |
| `kubb generate` | Per run, after every config or a failed config load. `--watch`: first build only |
| `kubb validate` | When validation finishes or fails                                                |
| `kubb studio`   | When the command finishes or fails                                               |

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
| `kubb.project_id`                                                    | An anonymous [project ID](#project-id), such as `"3f2a9c1b7d4e8a06"`               |
| `kubb.files_created`                                                 | Files generated, `0` outside `kubb generate`                                       |
| `kubb.status`                                                        | `"success"` or `"failed"`                                                          |
| `kubb.plugins`                                                       | Sorted plugin names, such as `["plugin-ts", "plugin-zod"]`                         |
| `kubb.plugin.<name>`                                                 | `true` per plugin, such as `kubb.plugin.plugin-ts`                                 |
| `kubb.plugin_options`                                                | Per plugin, `name` and the options shape as JSON, such as `{"enumType":"asConst"}` |
| `kubb.error_codes`                                                   | The error codes, sorted and joined by a comma. Only on a run with errors           |
| **`kubb.diagnostic` span event, one per code, severity, and plugin** |                                                                                    |
| `kubb.diagnostic.code`                                               | The diagnostic code                                                                |
| `kubb.diagnostic.severity`                                           | The event's severity                                                               |
| `kubb.diagnostic.plugin`                                             | The reporting plugin, when one reported it                                         |
| `kubb.diagnostic.location`                                           | What it points at: `schema`, `operation`, `document`, or `config`                  |
| `kubb.diagnostic.pointer`                                            | The pointer's shape, such as `#/components/schemas/*`                              |
| `kubb.diagnostic.error_type`                                         | The wrapped error's built-in class, such as `TypeError`                            |
| `kubb.diagnostic.error_code`                                         | The wrapped error's Node.js code, such as `ENOENT`                                 |
| `kubb.diagnostic.count`                                              | How often it was reported                                                          |

An event with a count above 1 takes its location, pointer, and error fields from the first report.

The resource attributes are `service.name: "kubb"`, `service.version`, and `telemetry.sdk.language: "nodejs"`. The request headers are `Kubb-Telemetry-Version: 1` and `Kubb-Telemetry-Source: kubb-cli`.

> [!WARNING]
> `kubb.plugin_options` holds the options' shape. Booleans, numbers, and enum-like strings (one word of letters and digits, up to 32 characters, such as `asConst`) keep their value. Other values become their type name, so `output.path` becomes `"string"`, an array `"array"`, a function `"function"`, and an object nested four or more levels `"object"`. A string under a secret-like key, such as `token` or `apiKey`, is always `"string"`.

> [!WARNING]
> `kubb.diagnostic.pointer` keeps OpenAPI and JSON Schema keywords and numbers up to four digits. Other segments become `*`, and a file or URL becomes `<file>`. A schema named after a keyword, such as `default`, is kept.

## Project ID

`kubb.project_id` lets Kubb count how many projects hit a problem, so one CI job that fails in a loop is not read as thousands of users.

- It is the first 16 characters of the SHA-256 hash of the git `origin` remote, read from `.git/config` as `host/owner/name`.
- A user name, password, or token in that URL is dropped before hashing.
- The remote itself is never sent, and the hash cannot be turned back into it. Someone who already knows the remote can compute the same hash.
- A project outside git, without an `origin` remote, or with a local path as remote sends no ID.

Kubb sends no user, machine, or session ID.

## What is not collected

- The spec contents
- The input path, project root, or generated file names
- Source code or generated code
- Diagnostic and error messages, or stack traces
- The git remote, branch, or commit
- A user, machine, or session identifier

Object keys in `kubb.plugin_options` are the exception: they are sent as written, such as file paths used as keys.

Telemetry reads one file, `.git/config`, for the project ID. It reads environment variables only to detect CI, an AI agent, and the opt-out.
