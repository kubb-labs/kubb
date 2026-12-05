---
layout: doc
title: kubb generate - Generate code from your API spec
description: The kubb generate command runs the code-generation pipeline from kubb.config.ts, with watch mode, dry runs, a CI check, plain output for CI and AI agents, and four reporters.
outline:
  - 2
  - 3
order: 2
navigation:
  title: kubb generate
  icon: i-iconoir-play
---

# kubb generate

`kubb generate` turns a spec into code with the plugins in [`kubb.config.ts`](/docs/5.x/reference/configuration). It is the default command, so `kubb` alone runs it.

```shell [Terminal]
kubb generate                  # input from the config
kubb generate ./petStore.yaml  # this spec instead
```

## Arguments

| Argument  | What it does                                                                                                                                                     |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `[input]` | Path, URL, or git input (`git+<repo>#<ref>:<path>`) of a Swagger or OpenAPI document. Overrides the config's [`input`](/docs/5.x/reference/configuration#input). |

## Options

| Flag                  | Alias | Default | What it does                                                                                                  |
| --------------------- | ----- | ------- | ------------------------------------------------------------------------------------------------------------- |
| `--config <path>`     | `-c`  |         | Path to a config file, such as `./kubb.staging.ts`.                                                           |
| `--log-level <level>` | `-l`  | `info`  | `silent`, `info`, or `verbose`. `verbose` shows plugin timings.                                               |
| `--silent`            | `-s`  | `false` | Same as `--log-level silent`.                                                                                 |
| `--verbose`           |       | `false` | Same as `--log-level verbose`.                                                                                |
| `--reporter <names>`  |       | `cli`   | Comma-separated [reporters](#reporters): `cli`, `json`, `file`, `html`.                                       |
| `--watch`             | `-w`  | `false` | Generate again when the local `input` file changes.                                                           |
| `--dry-run`           |       | `false` | Preview the run. Writes no files and skips formatting, linting, and `output.postGenerate`.                    |
| `--check`             |       | `false` | Write nothing, and exit with `1` when a generated file on disk is out of date. See [Check mode](#check-mode). |
| `--diff`              |       | `false` | Print a diff for each out-of-date file. Turns `--check` on.                                                   |
| `--force`             |       | `false` | Generate, format, and lint even when the run is [up to date](#up-to-date-runs).                               |
| `--no-lockfile`       |       | `false` | Generate without reading or writing [`kubb-lock.json`](#no-lockfile).                                         |

### Watch mode

`--watch` watches only a local `input` file. A URL or git input generates once. In an interactive terminal, `r` rebuilds and `q` quits. See [Watch mode details](#watch-mode-details).

### Check mode {#check-mode}

In CI, `--check` fails the pipeline when a spec or config change lands without its regenerated output.

```shell [Terminal]
kubb generate --check          # exit 1 when a file is out of date
kubb generate --check --diff   # also print what would change
```

[Check generated code in CI](/docs/5.x/how-to/recipes#check-generated-code-in-ci) has the workflows, and [Check mode details](#check-mode-details) has the rules.

## Reporters

A reporter renders a run. The config's [`reporters`](/docs/5.x/reference/configuration#reporters) registers all four by default, and `--reporter` picks which ones run.

| Reporter | Output                                                                                                                                                             |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `cli`    | The end-of-run [summary](#run-summary) in an interactive terminal, and [plain output](#plain-output) in CI, a pipe, or an AI agent.                                |
| `json`   | A machine-readable report on stdout, with the run log on stderr. [Machine-readable output](/docs/5.x/reference/diagnostics#machine-readable-output) has the shape. |
| `file`   | The summary, plugin timings, and problems in `.kubb/kubb[-<name>]-<timestamp>.log`. `<name>` is the config's `name`, if set.                                       |
| `html`   | A browsable report of the generated files and diagnostics in `.kubb/kubb[-<name>]-<timestamp>/index.html`.                                                         |

```shell [Terminal]
kubb generate --reporter file       # write a log file
kubb generate --reporter json       # print a JSON report for CI
kubb generate --reporter cli,html   # run two reporters
```

<a id="agent-output"></a>

### Plain output {#plain-output}

The `cli` reporter prints plain text outside an interactive terminal: in CI, in a pipe, or when an AI coding agent such as Claude Code, Cursor, or Codex runs `kubb generate`. It has no banner, spinner, color, step lines, or update notice. It lists at most 50 changed files and 20 problems, errors first, and counts the rest. Kubb Studio uses the same limits. A failed run prints:

```text [Plain output]
✗ kubb generate failed · 1 error · 19ms
output: ./src/gen
versions: kubb 5.31.0, @kubb/plugin-ts 5.31.0, @kubb/plugin-zod 5.31.0

error KUBB_REF_NOT_FOUND: Could not find a definition for #/components/schemas/Pet.
  at: openapi.yaml:14:15 (#/components/schemas/Pet)
  why: A `$ref` could not be resolved in the source document.
  fix: Add the schema under `components.schemas`, or fix the `$ref`. Run `kubb validate` to check the spec.
  docs: https://kubb.dev/docs/5.x/reference/diagnostics#kubb-ref-not-found

next: fix the errors above, then run `kubb generate` again
```

A successful run starts with a line such as `✓ kubb generate · 3 files changed · +11 -7 · 412ms`, then one line per file, such as `modified  src/gen/types/Pet.ts  +8 -5`. Warnings and the output of a failed formatter or linter follow the summary. A config that fails before its summary prints `✗ kubb generate failed` and its `config:` name above its problems. A `--check` without a readable `kubb-lock.json`, or with `--no-lockfile`, adds a `note:` line that says why a file that `output.format`, `output.lint`, or `output.postGenerate` changed shows as out of date.

An AI agent gets plain output even in a terminal. Kubb detects one from environment variables such as `AI_AGENT`, `CLAUDECODE`, `CURSOR_AGENT`, or `CODEX_SANDBOX`. For the live view, run Kubb in an interactive terminal without them, such as `env -u CLAUDECODE kubb generate`. Pass `--reporter json` for the JSON report.

## Exit codes

| Code | Without `--check`                                          | With `--check` or `--diff`                                                                |
| ---- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `0`  | The run succeeds.                                          | The files on disk are up to date.                                                         |
| `1`  | The config fails to load, or any config fails to generate. | A file would be added, modified, or deleted.                                              |
| `2`  | A flag or argument is invalid, such as an unknown flag.    | The config fails to load, any config fails to generate, or a flag or argument is invalid. |

One failing config does not stop the others. Ctrl+C exits with `130` and `SIGTERM` with `143`, also in watch mode.

## Less common cases {#less-common-cases}

### Watch mode details {#watch-mode-details}

Kubb does not watch the files the input references with `$ref`, such as `schemas/Pet.yaml`. After editing one, press `r` or run Kubb again.

| Event                 | What happens                                                                                                                 |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| The first build fails | Kubb keeps watching.                                                                                                         |
| A rebuild ends        | In an interactive terminal, a line shows the duration and the schemas and operations gained or lost. Then the changed files. |
| `r`                   | Rebuild.                                                                                                                     |
| `q`                   | Quit with exit code 0.                                                                                                       |
| Ctrl+C                | Quit with exit code 130.                                                                                                     |
| `SIGINT` or `SIGTERM` | Stop watching, write the reports, and exit with code 130 or 143.                                                             |

Reporters write once, when watching ends, so `--watch --reporter json` prints one JSON document that covers every build.

To turn off `clean` during incremental runs, read `watch` in a [config function](/docs/5.x/reference/configuration#config-function).

#### Adapter sources

An adapter's `sources` member lists the files and URLs its last `parse()` read, unreadable ones included. `kubb generate --watch` does not watch them. See [Adapters](/docs/5.x/reference/kit/adapters).

### Check mode details {#check-mode-details}

Kubb generates in memory, compares each file with the one on disk, and runs no formatter or linter.

A formatter changes the generated text, so it often differs from the file on disk. [`kubb-lock.json`](#kubb-lock) records what each file became after `output.format`, `output.lint`, and `output.postGenerate`. A file is up to date when:

- the file on disk holds the generated text, or
- `kubb-lock.json` lists the file with hashes that match the generated text and the file on disk.

Without `output.format`, `output.lint`, and `output.postGenerate`, the check needs no `kubb-lock.json`.

```text [Out of date]
  modified  src/gen/types/Pet.ts    +2 −1
  added     src/gen/types/Order.ts  +14 −0
  deleted   src/gen/types/Tag.ts    +0 −3

✗ 3 files out of date · 70 up to date (68 via kubb-lock.json)
  1 added · 1 modified · 1 deleted · +16 −4
  Run `kubb generate` to update them, or `kubb generate --diff` to see the changes.
  Finished in 412ms · ./src/gen · 4 plugins
```

Paths are relative to `root`. `--diff` prints each file's hunks below its row. Warnings, such as a missing `kubb-lock.json`, come before the verdict. When every file is up to date:

```text [Up to date]
✓ 71 files up to date · 68 via kubb-lock.json
  Finished in 407ms · ./src/gen · 4 plugins
```

The examples above show an interactive terminal. In [plain output](#plain-output), such as in CI, the first line holds the verdict, such as `✗ kubb generate --check: 3 files out of date · 412ms`, and each file follows on its own line.

A `deleted` file is one Kubb no longer generates. It appears only with [`output.clean`](/docs/5.x/reference/configuration#outputclean).

With `--reporter json`, each report holds `check.changed`, `check.files`, and `check.lockfile`, and `--diff` prints the diffs to stderr. See [Machine-readable output](/docs/5.x/reference/diagnostics#machine-readable-output).

`--check` differs from `--dry-run` in what it reports:

|                                           | `--dry-run` | `--check` |
| ----------------------------------------- | ----------- | --------- |
| Exit code when files would change         | `0`         | `1`       |
| Lists each out-of-date file with its path | No          | Yes       |
| Prints a diff with `--diff`               | No          | Yes       |

`--check` has these limits:

- It cannot run with `--watch`. With `--dry-run`, it behaves like `--check` alone.
- The config must use the default `fs` storage.
- With `output.format`, `output.lint`, or `output.postGenerate`, the line counts and `--diff` compare the disk with the code before those steps, so they can show more changed lines than a run would write.
- A new formatter version or formatter config does not fail the check. Run `kubb generate --force` after changing one.

### Up-to-date runs {#up-to-date-runs}

`kubb generate` skips the build when nothing it reads has changed since the last run. It prints "kubb-lock.json is up to date, generation is skipped", or `✓ kubb generate · up to date` in [plain output](#plain-output), and exits with `0`. Pass `--force` to generate anyway.

A run is up to date when all of these match [`kubb-lock.json`](#kubb-lock):

- The config, with the source of every function in it.
- The spec, and every local file it references with `$ref`.
- The versions of Kubb and of the `dependencies` and `devDependencies` in each `package.json` from `root` up to the workspace root. The workspace root is the first folder with a `pnpm-workspace.yaml`, a `.git`, or a `package.json` that sets `workspaces`.
- Every generated file on disk.

Kubb always generates when:

- The input is a URL or a git input, or the spec references a URL.
- The adapter does not list the files it read, or no `package.json` exists in `root` or above it.
- The config sets `output.postGenerate` or uses a storage other than `fs`.
- The command has `--watch`, `--check`, `--dry-run`, or a reporter other than `cli`.

> [!WARNING]
> Kubb misses changes to files the config imports, such as a helper module or a local plugin under the same version, and to formatter or linter config files. Run `kubb generate --force` after editing one.

A run that still generates, such as one with `--reporter json`, skips `output.format` and `output.lint` when nothing it reads changed and every file comes out unchanged. `--force` runs them.

### `kubb-lock.json` {#kubb-lock}

`kubb generate` writes `kubb-lock.json` to `root` on every run that writes files, with one entry per generated file. Commit it with the generated files. [Keep generated diffs reviewable](/docs/5.x/how-to/recipes#reviewable-diffs) collapses it in pull requests.

`--check` and `--dry-run` read it, so they work on a fresh checkout without running a formatter.

```json [kubb-lock.json]
{
  "lockfileVersion": 1,
  "inputs": {
    "src/gen": {
      "hash": "0c3bf1dc…",
      "sources": ["openapi.yaml"]
    }
  },
  "files": {
    "src/gen/types/Pet.ts": {
      "source": "647596c2…",
      "output": "002220b7…"
    }
  }
}
```

| Field             | Value                                                                                                                                        |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `lockfileVersion` | The format version. Kubb ignores a file with another version.                                                                                |
| `inputs`          | What each config last generated from, keyed by its `name`, else its `output.path`. Left out for an input Kubb cannot compare, such as a URL. |
| `hash`            | SHA-256 of the config, the package versions, and the `sources` content. Line endings count as `\n`.                                          |
| `sources`         | The spec and the local files it references, as paths from `root`.                                                                            |
| `files`           | One entry per generated file, keyed by its path from `root`.                                                                                 |
| `source`          | SHA-256 of the generated code.                                                                                                               |
| `output`          | SHA-256 of the file on disk after `output.format`, `output.lint`, and `output.postGenerate`. Line endings count as `\n`.                     |

- Do not edit `kubb-lock.json`. After a merge conflict, run `kubb generate` and commit the result.
- Without `kubb-lock.json`, `--check` reports formatted files as out of date, exits with `1`, and says to run `kubb generate`.

#### Generate without `kubb-lock.json` {#no-lockfile}

Pass `--no-lockfile` to skip the lockfile:

```shell
kubb generate --no-lockfile
```

- Kubb neither reads nor writes `kubb-lock.json`. An existing file stays as it is.
- Every run generates, formats, and lints. No run is skipped as [up to date](#up-to-date-runs).
- A formatted file is written again on each run, because Kubb cannot tell that the formatter produced it.
- `--check` and `--dry-run` count a file as unchanged only when it holds the generated text. With `output.format`, `output.lint`, or `output.postGenerate`, `--check --no-lockfile` usually exits with `1`.

### Run summary {#run-summary}

In an interactive terminal, the `cli` reporter ends a run with warnings, a verdict, the kinds of change, the next step, and a `Finished in` line with the duration, output path, and plugin count.

```text [Summary]
✓ Generated 18 files · 54 unchanged (12 via kubb-lock.json)
  14 added · 3 modified · 1 deleted · +312 −47
  Finished in 466ms · ./src/gen · 4 plugins
```

| Entry                          | What it counts                                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `unchanged`                    | Files whose content did not change, also when `output.clean` rewrites the folder.                                                    |
| `via kubb-lock.json`           | Unchanged files that differ from the generated text but match through [`kubb-lock.json`](#kubb-lock), such as formatted files.       |
| `added`, `modified`, `deleted` | Changes to the output on disk since before the run. Only the kinds that happened appear. Custom storage drivers leave this line out. |
| `+312 −47`                     | Lines added and removed, counted by line content, so a line moved inside a file counts as neither.                                   |

With `--dry-run`, the verdict starts with `◇ Dry run:` and says how many files would change, followed by "Nothing was written."
