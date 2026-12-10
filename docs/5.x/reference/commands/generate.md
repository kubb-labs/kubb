---
layout: doc
title: kubb generate - Generate code from your API spec
description: Run the code generation in kubb.config.ts with kubb generate. Watch the spec, preview a dry run, fail CI when the output is stale, and pick from four reporters.
outline:
  - 2
  - 3
order: 2
navigation:
  title: kubb generate
  icon: i-iconoir-play
---

# kubb generate

`kubb generate` turns a spec into code with the plugins in [`kubb.config.ts`](/docs/5.x/reference/configuration). `kubb` alone runs it.

```shell [Usage]
kubb generate [input] [options]
```

## Arguments

| Argument  | What it does                                                                                                                                                     |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `[input]` | Path, URL, or git input (`git+<repo>#<ref>:<path>`) of a Swagger or OpenAPI document. Overrides the config's [`input`](/docs/5.x/reference/configuration#input). |

## Options

| Flag                        | Default | What it does                                                                                                     |
| --------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------- |
| `--config`, `-c <path>`     |         | Path to a config file, such as `./kubb.staging.ts`.                                                              |
| `--log-level`, `-l <level>` | `info`  | `silent`, `info`, or `verbose`. `verbose` shows plugin timings. `--silent` (`-s`) and `--verbose` are shortcuts. |
| `--reporter <names>`        | `cli`   | Comma-separated [reporters](#reporters): `cli`, `json`, `file`, `html`.                                          |
| `--watch`, `-w`             | `false` | Generate again when the local `input` file changes. See [Watch mode](#watch-mode).                               |
| `--dry-run`                 | `false` | Preview the run. Writes no files and skips formatting, linting, and `output.postGenerate`.                       |
| `--check`                   | `false` | Write nothing, and exit with `1` when a generated file is out of date. See [Check mode](#check-mode).            |
| `--force`                   | `false` | Generate, format, and lint even when the run is [up to date](#up-to-date-runs).                                  |
| `--no-lockfile`             | `false` | Generate without reading or writing [`kubb-lock.json`](#no-lockfile).                                            |

## Examples

```shell [Terminal]
kubb generate ./petStore.yaml       # this spec instead of the config's
kubb generate --reporter cli,html   # run two reporters
```

For `--check` in a pipeline, see [Check generated code in CI](/docs/5.x/how-to/recipes#check-generated-code-in-ci).

## Reporters

[`reporters`](/docs/5.x/reference/configuration#reporters) registers all four by default, and `--reporter` picks which run. Reporters write once, when watching ends, so `--watch --reporter json` prints one JSON document covering every build.

| Reporter | Output                                                                                                                             |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `cli`    | The [run summary](#run-summary) in an interactive terminal, else [plain output](#plain-output).                                    |
| `json`   | A [machine-readable report](/docs/5.x/reference/diagnostics#machine-readable-output) on stdout, with the run log on stderr.        |
| `file`   | The summary, plugin timings, and problems in `.kubb/kubb[-<name>]-<timestamp>.log`, where `<name>` is the config's `name`, if set. |
| `html`   | A browsable report of the generated files and diagnostics in `.kubb/kubb[-<name>]-<timestamp>/index.html`.                         |

### Run summary {#run-summary}

In an interactive terminal, the `cli` reporter ends with warnings, the next step, and a summary:

```text [Summary]
✓ Generated 18 files · 54 unchanged (12 via kubb-lock.json)
  14 added · 3 modified · 1 deleted · +312 −47
  Finished in 466ms · ./src/gen · 4 plugins
```

- `unchanged` counts files whose content did not change, also when `output.clean` rewrites the folder. `via kubb-lock.json` counts those that match only through [`kubb-lock.json`](#kubb-lock), such as formatted files.
- `added`, `modified`, and `deleted` compare with the disk before the run. Only kinds that happened appear, and custom storage drivers leave the line out.
- `+312 −47` counts lines by content, so a line moved inside a file counts as neither.
- With `--dry-run`, the verdict starts with `◇ Dry run:`, counts the files that would change, and ends with "Nothing was written."

### Plain output {#plain-output}

The `cli` reporter prints plain text in CI, in a pipe, or when an AI coding agent such as Claude Code, Cursor, or Codex runs Kubb. It has no banner, spinner, color, step lines, or update notice, and lists at most 50 changed files and 20 problems, errors first. Kubb Studio uses the same limits.

```text [Plain output]
✗ kubb generate failed · 1 error · 19ms
output: ./src/gen

error KUBB_REF_NOT_FOUND: Could not find a definition for #/components/schemas/Pet.
  at: openapi.yaml:14:15 (#/components/schemas/Pet)
  fix: Add the schema under `components.schemas`, or fix the `$ref`. Run `kubb validate` to check the spec.
  docs: https://kubb.dev/docs/5.x/reference/diagnostics#kubb-ref-not-found
```

- A failed run also prints a `versions:` line, a `why:` row per problem, and a `next:` step. A config that fails before its summary prints its `config:` name.
- A successful run starts with `✓ kubb generate · 3 files changed · +11 -7 · 412ms`, then one line per file, such as `modified  src/gen/types/Pet.ts  +8 -5`, then warnings and failed formatter or linter output.
- A `--check` without a readable `kubb-lock.json`, or with `--no-lockfile`, adds a `note:` on why formatted files show as out of date.
- An AI agent gets plain output even in a terminal. Kubb detects one from variables such as `AI_AGENT`, `CLAUDECODE`, `CURSOR_AGENT`, or `CODEX_SANDBOX`. Unset them for the live view: `env -u CLAUDECODE kubb generate`.

## Watch mode {#watch-mode}

`--watch` watches only a local `input` file, and a URL or git input generates once. After a failed first build, Kubb keeps watching. To turn off `clean` during incremental runs, read `watch` in a [config function](/docs/5.x/reference/configuration#config-function).

### Keys and signals {#watch-mode-details}

| Input                 | What happens                                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `r`                   | Rebuild.                                                                                                           |
| A rebuild ends        | In an interactive terminal, prints its duration, the schemas and operations gained or lost, and the changed files. |
| `q`                   | Quit with exit code `0`.                                                                                           |
| Ctrl+C                | Quit with exit code `130`.                                                                                         |
| `SIGINT` or `SIGTERM` | Stop watching, write the reports, and exit with `130` or `143`.                                                    |

> [!WARNING]
> Kubb does not watch files the input references with `$ref` or an adapter's [`sources`](/docs/5.x/reference/kit/adapters). After editing one, press `r`.

## Check mode {#check-mode}

`--check` generates in memory and compares each file with the disk, without a formatter or linter. Unlike `--dry-run`, which exits with `0`, it exits with `1` when a file would change, and lists each one relative to `root`:

```text [Out of date]
  modified  src/gen/types/Pet.ts    +2 −1
  added     src/gen/types/Order.ts  +14 −0

✗ 2 files out of date · 70 up to date (68 via kubb-lock.json)
```

A file is up to date when it holds the generated text, or when [`kubb-lock.json`](#kubb-lock) lists it with hashes matching the generated text and the disk. The check needs the lockfile only with `output.format`, `output.lint`, or `output.postGenerate`.

- A `deleted` file is one Kubb no longer generates, shown only with [`output.clean`](/docs/5.x/reference/configuration#outputclean).
- Warnings, such as a missing `kubb-lock.json`, come before the verdict. In plain output, the first line holds it: `✗ kubb generate --check: 3 files out of date · 412ms`.
- With `--reporter json`, reports hold `check.changed`, `check.files`, and `check.lockfile`.
- It cannot run with `--watch`. With `--dry-run`, it behaves like `--check` alone.
- The config must use the default `fs` storage.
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
- The versions of Kubb and of the dependencies in each `package.json` from `root` up to the workspace root: the first folder with a `pnpm-workspace.yaml`, a `.git`, or a `package.json` that sets `workspaces`.
- Every generated file on disk.

Kubb always generates for a URL or git input, a spec that references a URL, an adapter that does not list the files it read, no `package.json` in or above `root`, `output.postGenerate`, a storage other than `fs`, or `--watch`, `--check`, `--dry-run`, or a reporter other than `cli`. Such a run still skips `output.format` and `output.lint` when nothing changed, unless `--force` is passed.

> [!WARNING]
> Kubb misses changes to files the config imports, such as a helper module or a local plugin under the same version, and to formatter or linter config files. Run `kubb generate --force` after editing one.

### `kubb-lock.json` {#kubb-lock}

Every run that writes files writes `kubb-lock.json` to `root`. Commit it with the generated files, and do not edit it: after a merge conflict, run `kubb generate`. `--check` and `--dry-run` read it, so they work on a fresh checkout without a formatter. Without it, `--check` reports formatted files as out of date. [Keep generated diffs reviewable](/docs/5.x/how-to/recipes#reviewable-diffs) collapses it in pull requests.

| Field                   | Value                                                                                                                                                                                         |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lockfileVersion`       | The format version. Kubb ignores a file with another version.                                                                                                                                 |
| `inputs.<name>.hash`    | SHA-256 of the config, the package versions, and the `sources` content. `<name>` is the config's `name`, else its `output.path`. The whole `inputs.<name>` entry is left out for a URL input. |
| `inputs.<name>.sources` | The spec and the local files it references, as paths from `root`.                                                                                                                             |
| `files.<path>.source`   | SHA-256 of the generated code, keyed by its path from `root`.                                                                                                                                 |
| `files.<path>.output`   | SHA-256 of the file after `output.format`, `output.lint`, and `output.postGenerate`.                                                                                                          |

Hashes count line endings as `\n`.

### Generate without `kubb-lock.json` {#no-lockfile}

`--no-lockfile` neither reads nor writes `kubb-lock.json`, and leaves an existing one as it is. Every run generates, formats, and lints, and rewrites formatted files. `--check` and `--dry-run` count a file as unchanged only when it holds the generated text, so with `output.format`, `output.lint`, or `output.postGenerate`, `--check --no-lockfile` usually exits with `1`.
