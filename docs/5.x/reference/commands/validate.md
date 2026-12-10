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

`kubb validate` checks a spec with the adapter in the Kubb config and generates nothing. Use it in CI or before committing a spec change.

::terminal
---

command: kubb validate ./petStore.yaml
output:

- ✓ Validation passed 84ms
- ''
- ' 1 specification validated'
- ' Input ./petStore.yaml'
- ' Adapter oas'

---

::

On failure, it prints the error with its code, fix, and docs link. When `@kubb/adapter-oas` is needed but missing, it prints the install command.

## Arguments

| Argument  | Required | What it does                                                                                                                                                            |
| --------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<input>` | Yes      | Path, URL, or git input of the spec, such as `https://petstore3.swagger.io/api/v3/openapi.json`. See [`input`](/docs/5.x/reference/configuration#input) for the format. |

## Options

| Flag                | Alias | Default | What it does                                                                                                      |
| ------------------- | ----- | ------- | ----------------------------------------------------------------------------------------------------------------- |
| `--config <path>`   | `-c`  |         | Path to the Kubb config. Without it, Kubb searches like [`kubb generate`](/docs/5.x/reference/commands/generate). |
| `--reporter <name>` |       | `cli`   | `cli` or `json`. See [Output](#output).                                                                           |

```shell [Terminal]
kubb validate ./schema.graphql --config ./kubb.config.ts
kubb validate ./openapi.yaml --reporter json
```

## Output {#output}

`--reporter json` prints one JSON object on stdout:

```json [Result]
{
  "status": "failed",
  "input": "./openapi.yaml",
  "adapters": ["oas"],
  "durationMs": 88,
  "diagnostics": [
    {
      "code": "KUBB_INVALID_SPEC",
      "severity": "error",
      "message": "API definition schema validation failed.",
      "title": "Invalid spec",
      "cause": "The document does not pass OpenAPI schema validation. Kubb still generates from it, but the output can be incomplete or wrong.",
      "help": "Fix each problem listed in the spec, then validate again.",
      "docsUrl": "https://kubb.dev/docs/5.x/reference/diagnostics#kubb-invalid-spec"
    }
  ]
}
```

Each diagnostic has the fields of the [`kubb generate` report](/docs/5.x/reference/diagnostics#machine-readable-output). Outside an interactive terminal, such as in CI, in a pipe, or when an AI agent runs `kubb validate`, the `cli` reporter prints them as plain text: a `✓ kubb validate` or `✗ kubb validate failed` line, then each problem on labeled `at:`, `why:`, `fix:`, and `docs:` rows.

## Which adapter runs

| Situation                    | Adapter                                                                                            |
| ---------------------------- | -------------------------------------------------------------------------------------------------- |
| A config is found or passed  | The adapter of each config entry.                                                                  |
| No config                    | `@kubb/adapter-oas`, for OpenAPI and Swagger documents.                                            |
| A found config fails to load | `@kubb/adapter-oas`. A config passed with `--config` that fails to load stops the command instead. |

See [Config loading](/docs/5.x/reference/configuration#config-loading).

## Exit codes

| Code | When                                                                                                                    |
| ---- | ----------------------------------------------------------------------------------------------------------------------- |
| `0`  | The spec is valid.                                                                                                      |
| `1`  | The spec is invalid, the `--config` file fails to load, a config entry has no adapter, or the adapter is not installed. |
| `2`  | The input argument is missing, or a flag is unknown or has an invalid value.                                            |
