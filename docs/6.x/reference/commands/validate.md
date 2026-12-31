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

`kubb validate` checks a spec with the adapter in the Kubb config, and generates nothing.

```shell [Usage]
kubb validate <input> [options]
```

## Arguments

::field-group

:::field{name="<input>" type="string" required}
Path, URL, or git input of the spec, as in [`input`](/docs/6.x/reference/configuration#input).

A relative path resolves from the config's [`root`](/docs/6.x/reference/configuration#root), or from the current folder without a config.
:::

::

## Options

| Flag                    | Default | What it does                                                                                       |
| ----------------------- | ------- | -------------------------------------------------------------------------------------------------- |
| `--config`, `-c <path>` |         | Kubb config. Without it, Kubb [searches for one](/docs/6.x/reference/configuration#config-loading) |
| `--json`                | `false` | Prints the [result as JSON](#json-output)                                                          |

## Examples

```shell [Terminal]
kubb validate ./petStore.yaml
kubb validate ./schema.graphql --config ./kubb.config.ts
kubb validate ./petStore.yaml --json
```

## Which adapter runs

| Situation                                  | Adapter                                      |
| ------------------------------------------ | -------------------------------------------- |
| A config is found or passed                | Each config entry's adapter                  |
| No config, or a found config fails to load | `@kubb/adapter-oas`, for OpenAPI and Swagger |
| A `--config` file fails to load            | None. The command stops                      |

When `@kubb/adapter-oas` is needed but missing, Kubb prints the install command.

> [!WARNING]
> When a found config fails to load, Kubb prints the reason and validates without its adapter. Pass the config with `--config` to stop instead.

## Output {#output}

In CI, in a pipe, or for an AI coding agent, Kubb prints [plain output](/docs/6.x/reference/commands/generate#plain-output):

- A `✓ kubb validate` or `✗ kubb validate failed` line.
- Per problem, the rows `at:`, `why:`, `fix:`, and `docs:`.

### JSON output {#json-output}

`--json` prints one `validation` object on stdout, and no other output:

```json [kubb validate ./petStore.yaml --json]
{
  "validation": {
    "status": "failed",
    "input": "./petStore.yaml",
    "adapters": ["oas"],
    "diagnostics": [
      {
        "code": "KUBB_INVALID_SPEC",
        "severity": "error",
        "message": "OpenAPI schema validation failed.\n\n/info must have required property 'title'",
        "location": { "kind": "document", "pointer": "#/info" },
        "help": "Fix each problem listed in the spec, then validate again.",
        "docsUrl": "https://kubb.dev/docs/6.x/reference/diagnostics#kubb-invalid-spec",
        "position": { "file": "petStore.yaml", "line": 2, "column": 1 }
      }
    ],
    "next": "fix the spec, then run `kubb validate` again"
  }
}
```

| Field         | What it holds                                                                                     |
| ------------- | ------------------------------------------------------------------------------------------------- |
| `status`      | `success` or `failed`. The exit code is `1` for `failed`                                          |
| `input`       | The spec as passed, without the credentials of a URL                                              |
| `adapters`    | The names of the adapters that read the spec                                                      |
| `diagnostics` | Each problem, and the warning for a config that did not load. `position` is its place in the spec |
| `next`        | What to fix first. Only on a failed result                                                        |

A missing argument or an unknown flag prints an [error](/docs/6.x/reference/commands#json-errors) on stderr.

## Exit codes

| Code | When                                                                                           |
| ---- | ---------------------------------------------------------------------------------------------- |
| `0`  | The spec is valid                                                                              |
| `1`  | The spec is invalid or unreadable, the `--config` file fails to load, or an adapter is missing |
| `2`  | The input argument is missing, or a flag is unknown or has an invalid value                    |
