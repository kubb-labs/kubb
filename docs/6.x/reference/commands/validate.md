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

| Argument  | What it does                                                                                                                                                                                                                                     |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `<input>` | Required. Path, URL, or git input of the spec. See [`input`](/docs/6.x/reference/configuration#input). A relative path resolves from the config's [`root`](/docs/6.x/reference/configuration#root), or from the current folder without a config. |

## Options

| Flag             | Default | What it does                                                                                                      |
| ---------------- | ------- | ----------------------------------------------------------------------------------------------------------------- |
| `--config`, `-c` |         | Path to the Kubb config. Without it, Kubb searches like [`kubb generate`](/docs/6.x/reference/commands/generate). |

## Examples

```shell [Terminal]
kubb validate ./petStore.yaml
kubb validate ./schema.graphql --config ./kubb.config.ts
```

## Which adapter runs

| Situation                                                                       | Adapter                                       |
| ------------------------------------------------------------------------------- | --------------------------------------------- |
| A config is [found](/docs/6.x/reference/configuration#config-loading) or passed | Each config entry's adapter.                  |
| No config, or a found config fails to load                                      | `@kubb/adapter-oas`, for OpenAPI and Swagger. |
| A `--config` file fails to load                                                 | None. The command stops.                      |

> [!WARNING]
> When a found config fails to load, Kubb prints the reason and validates without its adapter. Pass the config with `--config` to stop instead.

When `@kubb/adapter-oas` is needed but missing, Kubb prints the install command.

## Output {#output}

In CI, in a pipe, or when an AI coding agent runs it, Kubb prints [plain output](/docs/6.x/reference/commands/generate#plain-output): a `✓ kubb validate` or `✗ kubb validate failed` line, then `at:`, `why:`, `fix:`, and `docs:` rows per problem.

## Exit codes

| Code | When                                                                                                                                      |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | The spec is valid.                                                                                                                        |
| `1`  | The spec is invalid or cannot be read, the `--config` file fails to load, a config entry has no adapter, or the adapter is not installed. |
| `2`  | The input argument is missing, or a flag is unknown or has an invalid value.                                                              |
