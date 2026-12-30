---
layout: doc
title: kubb generate - Generate code from your API spec
description: Run the code generation in kubb.config.ts with kubb generate. Watch the spec, read the run summary, and see what Kubb prints in CI.
outline:
  - 2
  - 3
order: 2
navigation:
  title: kubb generate
  icon: i-iconoir-play
---

# kubb generate

`kubb generate` turns a spec into code with the plugins in [`kubb.config.ts`](/docs/6.x/reference/configuration). `kubb` alone runs it.

```shell [Usage]
kubb generate [input] [options]
```

## Arguments

| Argument  | What it does                                                                                                                                                                                                                                                                               |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `[input]` | Path, URL, or git input (`git+<repo>#<ref>:<path>`) of a Swagger or OpenAPI document. Overrides the config's [`input`](/docs/6.x/reference/configuration#input). A relative path resolves from the config's [`root`](/docs/6.x/reference/configuration#root), not from the current folder. |

## Options

| Flag                        | Default | What it does                                                                                                                                                        |
| --------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--config`, `-c <path>`     |         | Path to a config file, such as `./kubb.staging.ts`.                                                                                                                 |
| `--dry-run`                 | `false` | Generate without writing files, as with [`output.write: false`](/docs/6.x/reference/configuration#outputwrite). Formatting, linting, and `postGenerate` do not run. |
| `--log-level`, `-l <level>` | `info`  | `silent`, `info`, or `verbose`. `verbose` shows plugin timings. `--silent` (`-s`) and `--verbose` are shortcuts.                                                    |
| `--watch`, `-w`             | `false` | Generate again when the local `input` file changes. See [Watch mode](#watch-mode).                                                                                  |

## Examples

```shell [Terminal]
kubb generate ./petStore.yaml   # this spec instead of the config's
kubb generate --watch           # again on every change of the spec
```

To fail a pipeline when the committed output is out of date, see [Check generated code in CI](/docs/6.x/how-to/recipes#check-generated-code-in-ci).

## Output {#output}

In an interactive terminal, Kubb shows a live view and ends with the [run summary](#run-summary). In CI, in a pipe, or when an AI coding agent runs Kubb, it prints [plain output](#plain-output).

### Run summary {#run-summary}

In an interactive terminal, Kubb prints the errors and warnings, then a summary:

```text [Summary]
✓ Generated 18 files · 54 unchanged
  14 added · 3 modified · 1 deleted
  Finished in 466ms · ./src/gen · 4 plugins
```

- `unchanged` counts files whose content did not change, also when `output.clean` rewrites the folder.
- `added`, `modified`, and `deleted` compare with the disk before the run. Only kinds that happened appear. With `--dry-run` or `output.write: false`, Kubb leaves the line out.

### Plain output {#plain-output}

Kubb prints plain text in CI, in a pipe, or when an AI coding agent such as Claude Code, Cursor, or Codex runs Kubb. It has no banner, spinner, color, step lines, or update notice.

```text [Plain output]
✗ kubb generate failed · 1 error · 19ms
output: ./src/gen
versions: kubb 6.0.0, @kubb/adapter-oas 6.0.0, @kubb/plugin-barrel 6.0.0, @kubb/plugin-ts 6.0.17

error KUBB_REF_NOT_FOUND: Could not find a definition for #/components/schemas/Pet.
  at: openapi.yaml:14:15 (#/components/schemas/Pet)
  why: A `$ref` could not be resolved in the source document.
  fix: Add the schema under `components.schemas`, or fix the `$ref`. Run `kubb validate` to check the spec.
  docs: https://kubb.dev/docs/6.x/reference/diagnostics#kubb-ref-not-found

next: fix the errors above, then run `kubb generate` again
```

- Every config gets its own block. A config with a `name` also prints a `config:` line.
- A successful run starts with `✓ kubb generate · 3 files changed · 412ms`. After the `output:` and `versions:` lines, it prints one line per file, such as `modified  src/gen/types/Pet.ts`, then warnings and failed formatter or linter output.
- Each block lists at most 50 changed files and 20 problems, errors first. The [Kubb Studio connector](https://kubb.studio/docs/integrations/mcp) uses the same limits.
- An AI agent gets plain output even in a terminal. Kubb detects one from variables such as `AI_AGENT`, `CLAUDECODE`, `CURSOR_AGENT`, or `CODEX_SANDBOX`. Unset them for the live view: `env -u CLAUDECODE kubb generate`.

## Watch mode {#watch-mode}

`--watch` watches only a local `input` file. A URL or git input generates once.

- After a failed build, Kubb keeps watching.
- After each rebuild, Kubb prints the [run summary](#run-summary) or the [plain output](#plain-output) again. An interactive terminal also prints how long the rebuild took.
- To turn off `clean` during incremental runs, read `watch` in a [config function](/docs/6.x/reference/configuration#config-function).

### Signals {#watch-mode-details}

| Signal             | What happens                       |
| ------------------ | ---------------------------------- |
| Ctrl+C or `SIGINT` | Stop watching and exit with `130`. |
| `SIGTERM`          | Stop watching and exit with `143`. |

> [!WARNING]
> Kubb does not watch files the input references with `$ref` or an adapter's [`sources`](/docs/6.x/reference/kit/adapters). After editing one, save the `input` file again or restart `kubb generate --watch`.

## Exit codes

| Code | When                                                       |
| ---- | ---------------------------------------------------------- |
| `0`  | The run succeeds.                                          |
| `1`  | The config fails to load, or any config fails to generate. |
| `2`  | A flag or argument is invalid.                             |

One failing config does not stop the others.
