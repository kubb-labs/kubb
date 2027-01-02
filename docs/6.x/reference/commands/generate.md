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

::field-group

:::field{name="[input]" type="string"}
Path, URL, or git input (`git+<repo>#<ref>:<path>`) of a Swagger or OpenAPI document.

- It overrides the config's [`input`](/docs/6.x/reference/configuration#input).
- A relative path resolves from the config's [`root`](/docs/6.x/reference/configuration#root), not from the current folder.

:::

::

## Options

| Flag                        | Default | What it does                                                                                                 |
| --------------------------- | ------- | ------------------------------------------------------------------------------------------------------------ |
| `--config`, `-c <path>`     |         | Config file, such as `./kubb.staging.ts`                                                                     |
| `--dry-run`                 | `false` | Generates without writing files, like [`output.write: false`](/docs/6.x/reference/configuration#outputwrite) |
| `--json`                    | `false` | Prints the [result as JSON](#json-output). Not with `--watch`                                                |
| `--log-level`, `-l <level>` | `info`  | `silent`, `info`, or `verbose`, which shows plugin timings                                                   |
| `--silent`, `-s`            | `false` | Short for `--log-level silent`                                                                               |
| `--verbose`                 | `false` | Short for `--log-level verbose`                                                                              |
| `--watch`, `-w`             | `false` | Generates again when the local `input` file changes. See [Watch mode](#watch-mode)                           |

A dry run also skips formatting, linting, and `postGenerate`.

## Examples

```shell [Terminal]
kubb generate ./petStore.yaml   # this spec instead of the config's
kubb generate --watch           # again on every change of the spec
```

> [!TIP]
> To fail a pipeline when the committed output is out of date, see [Check generated code in CI](/docs/6.x/how-to/recipes#check-generated-code-in-ci).

## Output {#output}

| Where Kubb runs                                           | What it prints                                                           |
| --------------------------------------------------------- | ------------------------------------------------------------------------ |
| An interactive terminal                                   | A live view, the errors and warnings, then a [run summary](#run-summary) |
| CI or a pipe                                              | [Plain output](#plain-output)                                            |
| An AI coding agent, such as Claude Code, Cursor, or Codex | [Plain output](#plain-output), even in a terminal                        |

### Run summary {#run-summary}

```text [Summary]
✓ Generated 18 files · 54 unchanged
  14 added · 3 modified · 1 deleted
  Finished in 466ms · ./src/gen · 4 plugins
```

- `unchanged` counts files whose content did not change, also when `output.clean` rewrites the folder.
- `added`, `modified`, and `deleted` compare with the disk before the run. Only kinds that happened appear.
- `--dry-run` and `output.write: false` leave that second line out.

### Plain output {#plain-output}

Plain output is text without a banner, spinner, color, step lines, or update notice.

```text [Plain output]
✗ kubb generate failed · 1 error · 19ms
output: ./src/gen
versions: kubb 6.0.0, @kubb/adapter-oas 6.0.0, @kubb/plugin-ts 6.0.17

error KUBB_REF_NOT_FOUND: Could not find a definition for #/components/schemas/Pet.
  at: openapi.yaml:14:15 (#/components/schemas/Pet)
  why: A `$ref` could not be resolved in the source document.
  fix: Add the schema under `components.schemas`, or fix the `$ref`. Run `kubb validate` to check the spec.
  docs: https://kubb.dev/docs/6.x/reference/diagnostics#kubb-ref-not-found

next: fix the errors above, then run `kubb generate` again
```

A successful run prints:

1. `✓ kubb generate · 3 files changed · 412ms`.
2. The `output:` and `versions:` lines.
3. One line per file, such as `modified  src/gen/types/Pet.ts`.
4. Warnings, and failed formatter or linter output.

Every config gets its own block, with a `config:` line when it has a `name`. A block lists at most 50 changed files and 20 problems, errors first.

### JSON output {#json-output}

`--json` prints one `generation` object on stdout, and no other output:

```json [kubb generate --json]
{
  "generation": {
    "status": "failed",
    "files": 0,
    "dryRun": false,
    "diagnostics": [
      {
        "code": "KUBB_REF_NOT_FOUND",
        "severity": "error",
        "message": "Could not find a definition for #/components/schemas/Pet.",
        "location": { "kind": "schema", "pointer": "#/components/schemas/Pet" },
        "help": "Add the schema under `components.schemas`, or fix the `$ref`. Run `kubb validate` to check the spec.",
        "docsUrl": "https://kubb.dev/docs/6.x/reference/diagnostics#kubb-ref-not-found"
      }
    ],
    "warnings": []
  }
}
```

| Field         | What it holds                                                                          |
| ------------- | -------------------------------------------------------------------------------------- |
| `status`      | `success` or `failed`. The exit code is `1` for `failed`                               |
| `files`       | How many files every config generated. A dry run counts them without writing           |
| `dryRun`      | Whether `--dry-run` was passed                                                         |
| `diagnostics` | The errors, warnings, and notes of every config, and a config that did not load        |
| `warnings`    | What the run warned of without a diagnostic, such as a formatter that is not installed |

An invalid flag prints an [error](/docs/6.x/reference/commands#json-errors) on stderr.

## Watch mode {#watch-mode}

`--watch` watches only a local `input` file. A URL or git input generates once.

- Kubb keeps watching after a failed build.
- Each rebuild prints its summary or plain output again.
- To turn off `clean` during incremental runs, read `watch` in a [config function](/docs/6.x/reference/configuration#config-function).

> [!WARNING]
> Kubb does not watch files the input references with `$ref` or an adapter's [`sources`](/docs/6.x/reference/kit/adapters). After editing one, save the `input` file again or restart `kubb generate --watch`.

### Signals {#watch-mode-details}

| Signal             | What happens                        |
| ------------------ | ----------------------------------- |
| Ctrl+C or `SIGINT` | Stops watching and exits with `130` |
| `SIGTERM`          | Stops watching and exits with `143` |

## Exit codes

| Code | When                                                      |
| ---- | --------------------------------------------------------- |
| `0`  | The run succeeds                                          |
| `1`  | The config fails to load, or any config fails to generate |
| `2`  | A flag or argument is invalid                             |

One failing config does not stop the others.

## Less common cases {#less-common-cases}

::accordion

:::accordion-item{label="How do I get the live view when an AI agent runs Kubb?"}
Kubb detects an agent from variables such as `AI_AGENT`, `CLAUDECODE`, `CURSOR_AGENT`, or `CODEX_SANDBOX`. Unset them:

```shell [Terminal]
env -u CLAUDECODE kubb generate
```

:::

:::accordion-item{label="How do I change how much memory a run uses?"}
Kubb asks Node.js to clean up unused memory sooner while it generates, and less often once a run on a large spec needs more memory. To use your own setting, pass a `semi-space` size in MB. A lower number uses less memory, and a higher one can make a run on a large spec faster:

```shell [Terminal]
NODE_OPTIONS=--max-semi-space-size=16 kubb generate
```

:::

::
