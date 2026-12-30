---
layout: doc
title: kubb generate - Generate code from your API spec
description: Run the code generation in kubb.config.ts with kubb generate. Watch the spec, preview a dry run, fail CI when the output is stale, and read plain output in CI.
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

| Argument  | What it does                                                                                                                                                     |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `[input]` | Path, URL, or git input (`git+<repo>#<ref>:<path>`) of a Swagger or OpenAPI document. Overrides the config's [`input`](/docs/6.x/reference/configuration#input). |

## Options

| Flag                        | Default   | What it does                                                                                                                           |
| --------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `--config`, `-c <path>`     |           | Path to a config file, such as `./kubb.staging.ts`.                                                                                    |
| `--log-level`, `-l <level>` | `info`    | `silent`, `info`, or `verbose`. `verbose` shows plugin timings. `--silent` (`-s`) and `--verbose` are shortcuts.                       |
| `--reporter <name>`         | `default` | `default`, `json`, or `github`. `json` prints events for a script, and `github` annotates a pull request. See [Reporters](#reporters). |
| `--watch`, `-w`             | `false`   | Generate again when the local `input` file changes. See [Watch mode](#watch-mode).                                                     |
| `--dry-run`                 | `false`   | Preview the run. Writes no files and skips formatting, linting, and `output.postGenerate`.                                             |
| `--check`                   | `false`   | Write nothing, and exit with `1` when a generated file is out of date. See [Check mode](#check-mode).                                  |
| `--force`                   | `false`   | Generate, format, and lint even when the run is [up to date](#up-to-date-runs).                                                        |
| `--no-lockfile`             | `false`   | Generate without reading or writing [`kubb-lock.json`](#no-lockfile).                                                                  |

## Examples

```shell [Terminal]
kubb generate ./petStore.yaml   # this spec instead of the config's
kubb generate --check           # fail when the output is out of date
kubb generate --reporter json   # one JSON event per line, for a script
```

For `--check` in a pipeline, see [Check generated code in CI](/docs/6.x/how-to/recipes#check-generated-code-in-ci).

## Output {#output}

In an interactive terminal, Kubb shows a live view and ends with the [run summary](#run-summary). In CI, in a pipe, or when an AI coding agent runs Kubb, it prints [plain output](#plain-output).

### Run summary {#run-summary}

In an interactive terminal, Kubb ends with warnings, the next step, and a summary:

```text [Summary]
✓ Generated 18 files · 54 unchanged (12 via kubb-lock.json)
  14 added · 3 modified · 1 deleted · +312 −47
  Finished in 466ms · ./src/gen · 4 plugins
```

- `unchanged` counts files whose content did not change, also when `output.clean` rewrites the folder. `via kubb-lock.json` counts those that match only through [`kubb-lock.json`](#kubb-lock), such as formatted files.
- `added`, `modified`, and `deleted` compare with the disk before the run. Only kinds that happened appear, and a config with `output.write: false` leaves the line out.
- `+312 −47` counts lines by content, so a line moved inside a file counts as neither.
- With `--dry-run`, the verdict starts with `◇ Dry run:`, counts the files that would change, and ends with "Nothing was written."

### Plain output {#plain-output}

Kubb prints plain text in CI, in a pipe, or when an AI coding agent such as Claude Code, Cursor, or Codex runs Kubb. It has no banner, spinner, color, step lines, or update notice, and lists at most 50 changed files and 20 problems, errors first. Kubb Studio uses the same limits.

```text [Plain output]
✗ kubb generate failed · 1 error · 19ms
output: ./src/gen

error KUBB_REF_NOT_FOUND: Could not find a definition for #/components/schemas/Pet.
  at: openapi.yaml:14:15 (#/components/schemas/Pet)
  fix: Add the schema under `components.schemas`, or fix the `$ref`. Run `kubb validate` to check the spec.
  docs: https://kubb.dev/docs/6.x/reference/diagnostics#kubb-ref-not-found
```

- A failed run also prints a `versions:` line, a `why:` row per problem, and a `next:` step. A config that fails before its summary prints its `config:` name.
- A successful run starts with `✓ kubb generate · 3 files changed · +11 -7 · 412ms`, then one line per file, such as `modified  src/gen/types/Pet.ts  +8 -5`, then warnings and failed formatter or linter output.
- A `--check` without a readable `kubb-lock.json`, or with `--no-lockfile`, adds a `note:` on why formatted files show as out of date.
- An AI agent gets plain output even in a terminal. Kubb detects one from variables such as `AI_AGENT`, `CLAUDECODE`, `CURSOR_AGENT`, or `CODEX_SANDBOX`. Unset them for the live view: `env -u CLAUDECODE kubb generate`.

### Reporters {#reporters}

`--reporter` sets who the output is for:

::field-group

:::field{name="default" type="string"}
Prints the live view or the plain output above. This is the default.
:::

:::field{name="json" type="string"}
Prints one JSON [event](/docs/6.x/reference/kit/hooks#event-types) per line to stdout, and nothing else there. The plain output goes to stderr, at the `--log-level` you set. `--verbose` adds error stacks to the events, and they hold local paths. The up-to-date message of a skipped run is a `kubb:message`.

```shell [Terminal]
kubb generate --reporter json | jq -r 'select(.type == "kubb:diagnostic") | .data.message'
```
:::

:::field{name="github" type="string"}
Prints the output of `default`, plus a [workflow command](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands) per problem. In GitHub Actions, the problem then shows up in the pull request, on its line of the spec.
:::

::

With `--check`, `json` and `github` report a config that cannot be read or a build that fails. Files that are out of date show up in the exit code and the log.

## Watch mode {#watch-mode}

`--watch` watches only a local `input` file, and a URL or git input generates once. After a failed first build, Kubb keeps watching. To turn off `clean` during incremental runs, read `watch` in a [config function](/docs/6.x/reference/configuration#config-function).

### Signals {#watch-mode-details}

| Input                 | What happens                                                                         |
| --------------------- | ------------------------------------------------------------------------------------ |
| A rebuild ends        | In an interactive terminal, prints its duration and the changed files.               |
| Ctrl+C or `SIGINT`    | Stop watching and exit with `130`.                                                   |
| `SIGTERM`             | Stop watching and exit with `143`.                                                   |

> [!WARNING]
> Kubb does not watch files the input references with `$ref` or an adapter's [`sources`](/docs/6.x/reference/kit/adapters). After editing one, save the `input` file again or restart `kubb generate --watch`.

## Check mode {#check-mode}

`--check` generates in memory and compares each file with the disk, without a formatter or linter. Unlike `--dry-run`, which exits with `0`, it exits with `1` when a file would change, and lists each one relative to `root`:

```text [Out of date]
  modified  src/gen/types/Pet.ts    +2 −1
  added     src/gen/types/Order.ts  +14 −0

✗ 2 files out of date · 70 up to date (68 via kubb-lock.json)
```

A file is up to date when it holds the generated text, or when [`kubb-lock.json`](#kubb-lock) lists it with hashes matching the generated text and the disk. The check needs the lockfile only with `output.format`, `output.lint`, or `output.postGenerate`.

- A `deleted` file is one Kubb no longer generates, shown only with [`output.clean`](/docs/6.x/reference/configuration#outputclean).
- Warnings, such as a missing `kubb-lock.json`, come before the verdict. In plain output, the first line holds it: `✗ kubb generate --check: 3 files out of date · 412ms`.
- It cannot run with `--watch`. With `--dry-run`, it behaves like `--check` alone.
- The config must not set [`output.write`](/docs/6.x/reference/configuration#outputwrite) to `false`.
- With `output.format`, `output.lint`, or `output.postGenerate`, line counts compare the disk with the code before those steps, so they can exceed what a run would write.
- A new formatter version or config does not fail the check. Run `kubb generate --force` after changing one.

## Exit codes

| Code | Without `--check`                                          | With `--check`                                                                            |
| ---- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `0`  | The run succeeds.                                          | The files on disk are up to date.                                                         |
| `1`  | The config fails to load, or any config fails to generate. | A file would be added, modified, or deleted.                                              |
| `2`  | A flag or argument is invalid.                             | The config fails to load, any config fails to generate, or a flag or argument is invalid. |

One failing config does not stop the others.

## Less common cases {#less-common-cases}

### Up-to-date runs {#up-to-date-runs}

When nothing it reads changed since the last run, `kubb generate` skips the build, prints `kubb-lock.json is up to date, generation is skipped. Use --force to generate anyway.` (in plain output, a line starting `✓ kubb generate · up to date`), and exits with `0`. A run is up to date when these match [`kubb-lock.json`](#kubb-lock):

- The config, with the source of every function in it.
- The spec and every local `$ref` file.
- The versions of Kubb, of each dependency that depends on Kubb or ships a `kubb-extension.json`, and of the tools set in `output.format` and `output.lint`. Kubb reads them from each `package.json` from `root` up to the workspace root: the first folder with a `pnpm-workspace.yaml`, a `.git`, or a `package.json` that sets `workspaces`.
- Every generated file on disk.

Kubb always generates for a URL or git input, a spec that references a URL, an adapter that does not list the files it read, no `package.json` in or above `root`, `output.postGenerate`, `output.write: false`, or `--watch`, `--check`, or `--dry-run`. Such a run still skips `output.format` and `output.lint` when nothing changed, unless `--force` is passed.

> [!WARNING]
> Kubb misses changes to files the config imports, such as a helper module or a local plugin under the same version, to formatter or linter config files, and to a value a config function captured, such as a macro's argument. Run `kubb generate --force` after editing one.

### `kubb-lock.json` {#kubb-lock}

Every run that writes files writes `kubb-lock.json` to `root`. Commit it with the generated files, and do not edit it: after a merge conflict, run `kubb generate`. `--check` and `--dry-run` read it, so they work on a fresh checkout without a formatter. Without it, `--check` reports formatted files as out of date. [Keep generated diffs reviewable](/docs/6.x/how-to/recipes#reviewable-diffs) collapses it in pull requests.

| Field                   | Value                                                                                                                                                                                                                               |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lockfileVersion`       | The format version. Kubb ignores a file with another version.                                                                                                                                                                       |
| `inputs.<name>.hash`    | SHA-256 of the config, the `sources` content, and the versions of Kubb, its extensions, and the output tools. `<name>` is the config's `name`, else its `output.path`. The whole `inputs.<name>` entry is left out for a URL input. |
| `inputs.<name>.sources` | The spec and the local files it references, as paths from `root`.                                                                                                                                                                   |
| `files.<path>.source`   | SHA-256 of the generated code, keyed by its path from `root`.                                                                                                                                                                       |
| `files.<path>.output`   | SHA-256 of the file after `output.format`, `output.lint`, and `output.postGenerate`.                                                                                                                                                |

Hashes count line endings as `\n`.

### Generate without `kubb-lock.json` {#no-lockfile}

`--no-lockfile` neither reads nor writes `kubb-lock.json`, and leaves an existing one as it is. Every run generates, formats, and lints, and rewrites formatted files. `--check` and `--dry-run` count a file as unchanged only when it holds the generated text, so with `output.format`, `output.lint`, or `output.postGenerate`, `--check --no-lockfile` usually exits with `1`.
