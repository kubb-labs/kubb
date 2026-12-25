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

Telemetry is on by default. Turn it off for this machine with [`kubb telemetry disable`](/docs/5.x/reference/commands/telemetry):

```shell [Terminal]
kubb telemetry disable
```

Or set `DO_NOT_TRACK` ([Console Do Not Track](https://consoledonottrack.com/)) or `KUBB_DISABLE_TELEMETRY` to `1` or `true`, for example in CI. Either way Kubb sends nothing and prints no notice.

```shell [Terminal]
DO_NOT_TRACK=1 kubb generate
```

`DO_NOT_TRACK` and `KUBB_DISABLE_TELEMETRY` also make the [security rules](/docs/5.x/reference/security) deny the telemetry host. `net.proxy` and `net.transport` do not apply to the sender process.

## See what is sent

Set `KUBB_TELEMETRY_DEBUG=1` to print the payload to stderr. Kubb then sends nothing.

```shell [Terminal]
KUBB_TELEMETRY_DEBUG=1 kubb generate
```

## When Kubb sends it

A detached process sends the event, so the CLI exits without waiting. The request fails silently after 5 seconds, never interrupting a run.

| Command         | Sends one event                                                                  |
| --------------- | -------------------------------------------------------------------------------- |
| `kubb generate` | Per run, after every config or a failed config load. `--watch`: first build only |
| `kubb validate` | When validation finishes or fails                                                |
| `kubb studio`   | When the command finishes or fails                                               |

The first command on a machine prints a notice to stderr, except with `--json` or under an AI coding agent, which still send. Kubb stores that it printed the notice in `~/.kubb/telemetry.json` and stays quiet after. `--help`, `-h`, `--version`, `-v`, and `kubb telemetry` print no notice and send no event.

## What is collected

Each event is an [OpenTelemetry OTLP](https://opentelemetry.io/docs/languages/sdk-configuration/otlp-exporter/) trace with one span, sent as JSON to `https://otlp.kubb.dev/v1/traces`, named after the command, with start and end times, a status, and random ids.

| Attribute                                                                   | Value                                                                                               |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `kubb.command`                                                              | The command, such as `"generate"`                                                                   |
| `kubb.status`                                                               | `"success"` or `"failure"`                                                                          |
| `process.runtime.name`                                                      | `"node"`, `"bun"`, or `"deno"`                                                                      |
| `process.runtime.version`                                                   | The runtime major version, such as `"22"`                                                           |
| `os.type`                                                                   | Such as `"linux"`, `"darwin"`, or `"windows"`                                                       |
| `host.arch`                                                                 | The CPU architecture, such as `"amd64"` or `"arm64"`                                                |
| `process.interactive`                                                       | Whether stdin is a terminal, usually a person typing                                                |
| `kubb.ci`                                                                   | Whether the run is in CI                                                                            |
| `kubb.ci_name`                                                              | The CI provider, such as `"GitHub Actions"`. Only for a known provider                              |
| `kubb.docker`                                                               | Whether the run is in a Docker container                                                            |
| `kubb.package_manager`                                                      | `"npm"`, `"pnpm"`, `"yarn"`, `"bun"`, or `"deno"`, when one started the CLI                         |
| `kubb.package_manager_version`                                              | The package manager's major version, such as `"10"`                                                 |
| `kubb.agent`                                                                | The detected AI coding agent, such as `"claude-code"`. Only a known agent name                      |
| `kubb.project_id`                                                           | An anonymous [project ID](#project-id), such as `"3f2a9c1b7d4e8a06"`                                |
| `kubb.file_count`                                                           | Files generated, `0` outside `kubb generate`                                                        |
| `kubb.operation_count`                                                      | Operations in the parsed input. Only on `kubb generate` with at least one operation or schema       |
| `kubb.schema_count`                                                         | Schemas in the parsed input. Only on `kubb generate` with at least one operation or schema          |
| `kubb.plugins`                                                              | The plugin names, sorted and joined by a comma, such as `"plugin-ts,plugin-zod"`. Only with plugins |
| `kubb.plugin_options`                                                       | Per plugin, `name` and the options shape as JSON, such as `{"enumType":"asConst"}`                  |
| `kubb.error_codes`                                                          | The error codes, sorted and joined by a comma. Only on a run with errors                            |
| **`kubb.diagnostic` span event, one per code, severity, and plugin**        |                                                                                                     |
| `kubb.diagnostic.code`                                                      | The diagnostic code                                                                                 |
| `kubb.diagnostic.severity`                                                  | The event's severity                                                                                |
| `kubb.diagnostic.plugin`                                                    | The reporting plugin, when one reported it                                                          |
| `kubb.diagnostic.location.kind`                                             | What it points at: `schema`, `operation`, `document`, or `config`                                   |
| `kubb.diagnostic.location.pointer`                                          | The pointer's shape, such as `#/components/schemas/*`                                               |
| `kubb.diagnostic.cause_code`                                                | The wrapped error's Node.js code, such as `ENOENT`                                                  |
| `error.type`                                                                | The wrapped error's built-in class, such as `TypeError`                                             |
| `kubb.diagnostic.count`                                                     | How often it was reported                                                                           |
| **`kubb.step` span event, one per format, lint, or `postGenerate` command** |                                                                                                     |
| `kubb.step.name`                                                            | `format`, `lint`, or `post_generate`                                                                |
| `kubb.step.tool`                                                            | The program, only when it is a known tool such as `prettier`, `biome`, or `eslint`                  |
| `kubb.step.status`                                                          | `"success"` or `"failure"`                                                                          |
| `kubb.step.duration_ms`                                                     | How long the command ran, in milliseconds                                                           |
| `kubb.step.exit_code`                                                       | The exit code, when the command ran to its end                                                      |

An event with a count above 1 takes its location, pointer, and error fields from the first report.

The resource attributes are `service.name: "kubb"`, `service.version`, and `telemetry.sdk.language: "nodejs"`. The request headers are `Kubb-Telemetry-Version: 1` and `Kubb-Telemetry-Source: kubb-cli`.

> [!WARNING]
> `kubb.plugin_options` holds the options' shape. Booleans, numbers, and enum-like strings (one word of letters and digits, up to 32 characters, such as `asConst`) keep their value. Other values become their type name, so `output.path` becomes `"string"`, an array `"array"`, a function `"function"`, and an object nested four or more levels `"object"`. A string under a secret-like key, such as `token` or `apiKey`, is always `"string"`.

> [!WARNING]
> `kubb.diagnostic.location.pointer` keeps OpenAPI and JSON Schema keywords and numbers up to four digits. Other segments become `*`, and a file or URL becomes `<file>`. A schema named after a keyword, such as `default`, is kept.

## Project ID

`kubb.project_id` lets Kubb count how many projects hit a problem, so one CI job that fails in a loop is not read as thousands of users.

- It is the first 16 characters of the SHA-256 hash of the git `origin` remote, read from `.git/config` as `host/owner/name`.
- A user name, password, or token in that URL is dropped before hashing.
- The remote itself is never sent. The hash has no salt, so someone who knows or guesses the remote, such as a public repository, can compute the same hash.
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

Telemetry reads `.git/config` for the project ID (in a worktree or submodule also the `.git` file and `commondir`) and `~/.kubb/telemetry.json` for the `kubb telemetry` setting. It checks whether `/.dockerenv` exists. It reads environment variables only to detect CI, the package manager, an AI agent, debug mode, and the opt-out. A `postGenerate` command is never sent, only the name of a known tool.
