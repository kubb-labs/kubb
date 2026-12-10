---
layout: doc
title: kubb validate - Check an API spec
description: The validate command checks a specification with the adapter in the Kubb config, or the OpenAPI adapter without one, and runs no generation.
outline:
  - 2
  - 3
order: 3
navigation:
  title: kubb validate
  icon: i-iconoir-check-circle
---

# kubb validate

`kubb validate` checks a spec with the adapter in the Kubb config and generates nothing.

```shell [Usage]
kubb validate <input> [options]
```

## Arguments

| Argument  | What it does                                                                                           |
| --------- | ------------------------------------------------------------------------------------------------------ |
| `<input>` | Required. Path, URL, or git input of the spec. See [`input`](/docs/5.x/reference/configuration#input). |

## Options

| Flag                | Default | What it does                                                                                                      |
| ------------------- | ------- | ----------------------------------------------------------------------------------------------------------------- |
| `--config`, `-c`    |         | Path to the Kubb config. Without it, Kubb searches like [`kubb generate`](/docs/5.x/reference/commands/generate). |
| `--reporter <name>` | `cli`   | `cli` or `json`. See [Output](#output).                                                                           |

## Examples

```shell [Terminal]
kubb validate ./petStore.yaml
kubb validate ./schema.graphql --config ./kubb.config.ts
```

## Which adapter runs

| Situation                                                                       | Adapter                                       |
| ------------------------------------------------------------------------------- | --------------------------------------------- |
| A config is [found](/docs/5.x/reference/configuration#config-loading) or passed | Each config entry's adapter.                  |
| No config, or a found config fails to load                                      | `@kubb/adapter-oas`, for OpenAPI and Swagger. |
| A `--config` file fails to load                                                 | None. The command stops.                      |

When `@kubb/adapter-oas` is needed but missing, Kubb prints the install command.

## Output {#output}

Outside an interactive terminal, the `cli` reporter prints [plain output](/docs/5.x/reference/commands/generate#plain-output): a `✓ kubb validate` or `✗ kubb validate failed` line, then `at:`, `why:`, `fix:`, and `docs:` rows per problem.

`--reporter json` prints one object on stdout, with the diagnostic fields of the [`kubb generate` report](/docs/5.x/reference/diagnostics#machine-readable-output):

```json [Result]
{
  "status": "failed",
  "input": "./openapi.yaml",
  "adapters": ["oas"],
  "durationMs": 88,
  "diagnostics": [{ "code": "KUBB_INVALID_SPEC", "severity": "error", "message": "API definition schema validation failed." }]
}
```

## Exit codes

| Code | When                                                                                                                    |
| ---- | ----------------------------------------------------------------------------------------------------------------------- |
| `0`  | The spec is valid.                                                                                                      |
| `1`  | The spec is invalid, the `--config` file fails to load, a config entry has no adapter, or the adapter is not installed. |
| `2`  | The input argument is missing, or a flag is unknown or has an invalid value.                                            |
