---
layout: doc
title: Kubb CLI commands - Flags, env vars, and exit codes
description: Every kubb CLI command with links to its reference, plus the global flags, environment variables, and exit codes all commands share.
outline: [2, 3]
navigation:
  title: Commands
  icon: i-iconoir-terminal
---

# Commands

The `kubb` CLI generates code from a [configuration](/docs/6.x/reference/configuration) and manages extensions from the [extension registry](/extensions). `kubb` alone runs `kubb generate`.

```shell [Usage]
kubb <command> [options]
```

## Commands

| Command                                                             | What it does                                 |
| ------------------------------------------------------------------- | -------------------------------------------- |
| [`kubb init`](/docs/6.x/reference/commands/init)                    | Sets up a config and plugins, then generates |
| [`kubb generate [input]`](/docs/6.x/reference/commands/generate)    | Generates code from `kubb.config.ts`         |
| [`kubb validate <input>`](/docs/6.x/reference/commands/validate)    | Checks a spec without generating             |
| [`kubb add [ids...]`](/docs/6.x/reference/commands/add)             | Installs extensions from the registry        |
| [`kubb update [ids...]`](/docs/6.x/reference/commands/update)       | Updates extensions to the pinned version     |
| [`kubb remove [ids...]`](/docs/6.x/reference/commands/remove)       | Removes plugins and uninstalls them          |
| [`kubb studio [action]`](/docs/6.x/reference/commands/studio)       | Connects the project to Kubb Studio          |
| [`kubb telemetry [action]`](/docs/6.x/reference/commands/telemetry) | Shows, enables, or disables telemetry        |
| [`kubb complete <shell>`](/docs/6.x/reference/commands/complete)    | Prints the shell completion script           |

## Global flags

| Flag        | Alias | What it does                                   |
| ----------- | ----- | ---------------------------------------------- |
| `--help`    | `-h`  | Prints help. `kubb --help` lists every command |
| `--version` | `-v`  | Prints the CLI version                         |

## JSON output {#json-output}

`--json` prints the result of a command as one JSON document on stdout, for a script or an AI coding agent.

| Command                                                                | What `--json` prints                                                              |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| [`kubb generate`](/docs/6.x/reference/commands/generate#json-output)   | `generation`: the status, files, and diagnostics                                  |
| [`kubb validate`](/docs/6.x/reference/commands/validate#json-output)   | `validation`: the status, adapters, and problems                                  |
| [`kubb telemetry`](/docs/6.x/reference/commands/telemetry#json-output) | `telemetry`: the setting and what overrides it                                    |
| [`kubb studio list`](/docs/6.x/reference/commands/studio)              | `projects`: the paired projects and their workers                                 |
| `kubb init`, `kubb add`, `kubb update`, `kubb remove`                  | [`setup`, `addition`, `update`, `removal`](#setup-json): the outcome of each step |
| Any command with `--help`                                              | `help`: the command, its arguments, and its flags                                 |
| `kubb --version`                                                       | `version`                                                                         |

`kubb studio build` and `kubb studio push` print [their own JSON](/docs/6.x/reference/commands/studio#build-output), and their `--help` and `--version` stay text with `--json`.

### Setup commands {#setup-json}

`kubb init`, `kubb add`, `kubb update`, and `kubb remove` print the same shape, under `setup`, `addition`, `update`, or `removal`:

```json [stdout]
{
  "addition": {
    "status": "success",
    "dryRun": false,
    "outcomes": [
      {
        "id": "plugin-zod",
        "package": "@kubb/plugin-zod",
        "version": "5.14.4",
        "status": "success",
        "message": "Plugin ready",
        "details": ["Packages  2 installed with pnpm", "+ pluginZod()", "Next     kubb generate"]
      }
    ],
    "warnings": [],
    "errors": []
  }
}
```

| Field      | What it holds                                                                                    |
| ---------- | ------------------------------------------------------------------------------------------------ |
| `status`   | The worst status of the outcomes: `failed`, `warning`, `planned`, or `success`. `canceled` when every outcome is       |
| `dryRun`   | Whether `--dry-run` was set. A dry run ends as `planned`                                         |
| `outcomes` | One per extension, with its `id`, `package`, and `version`, and one for the run where it has one |
| `warnings` | What the command warned of, such as an extension `update` skipped                                |
| `errors`   | What failed                                                                                      |

- An outcome of `kubb update` also has `from`, the installed version.
- A prompt would break the JSON, so `--json` needs `--yes` or `--dry-run`, and `kubb init` needs `--yes`. Without them the command answers `confirmation_required`.
- `kubb add` and `kubb remove` need an id with `--json`.

### Errors {#json-errors}

With `--json`, a command that cannot run prints one line of JSON on stderr, and nothing on stdout:

```json [stderr]
{
  "status": "action_required",
  "reason": "required_positional",
  "message": "Positional argument 'input' is required",
  "next": [{ "command": "kubb validate --help", "argv": ["kubb", "validate", "--help"], "when": "See the arguments of the command" }],
  "data": { "issues": [{ "field": "input", "reason": "required_positional", "message": "Positional argument 'input' is required" }] }
}
```

| Field     | What it holds                                                                                     |
| --------- | ------------------------------------------------------------------------------------------------- |
| `status`  | `action_required` when the input can be fixed, `error` when the command failed while it ran       |
| `reason`  | Why, in snake_case, such as `unknown_option`. `json_not_supported` for a command not listed above |
| `message` | The text a run without `--json` prints                                                            |
| `next`    | The command that shows the arguments. Only with `action_required`                                 |
| `data`    | `issues`: each wrong argument, with its `field`                                                   |

A spec that fails validation, or a config that fails to generate, is a result, not an error. It is on stdout with `"status": "failed"`, and the exit code is `1`.

## Extension commands {#extension-commands}

`add`, `update`, and `remove` share these rules.

### Registry ids {#ids}

An id is `<owner>/<slug>`, such as `acme/plugin-graphql`.

- A bare `<slug>` means `kubb-labs/<slug>`.
- Both parts are lowercase letters and digits, joined by single hyphens.
- For an unknown id, `add` and `remove` suggest up to three close ids.

### Versions {#versions}

- An npm pin installs as `<package>@<version>`, a GitHub release pin as `github:<owner>/<repo>#<commit>`.
- `add` refuses an extension that does not support the running Kubb or Node.js version. `update` skips it.

### Project files {#project-files}

| What                 | Where the commands find it                                                                    |
| -------------------- | --------------------------------------------------------------------------------------------- |
| Installed extensions | `dependencies` and `devDependencies` in the current folder's `package.json`                   |
| Config file          | `--config`, or [the config search](/docs/6.x/reference/configuration#how-kubb-loads-a-config) |
| Package manager      | `packageManager` in `package.json`, a lockfile, or else `npm`                                 |

- The package manager is `npm`, `pnpm`, `yarn`, or `bun`.
- With several config entries, `add` and `remove` edit the first.
- Extensions install as dev dependencies, [runtime libraries](/docs/6.x/reference/commands/add#add-runtime-dependencies) as dependencies.

## Environment variables

Every command reads these:

| Variable                                 | Value                          | What it does                                                                                                   |
| ---------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `KUBB_DISABLE_TELEMETRY`, `DO_NOT_TRACK` | `1` or `true`                  | Turns off telemetry and its notice                                                                             |
| `KUBB_TELEMETRY_DEBUG`                   | `1` or `true`                  | Prints the [telemetry](/docs/6.x/reference/telemetry#see-what-is-sent) payload to stderr, and sends nothing    |
| `KUBB_DEBUG`                             | `1` or `true`                  | Adds source maps to stack traces, and slows startup                                                            |
| `NODE_DISABLE_COMPILE_CACHE`             | `1`                            | Stops Node.js from keeping compiled code in the temp folder, which makes later runs start faster               |
| `CI`                                     | Any but `false` or `0`         | [Plain output](/docs/6.x/reference/commands/generate#plain-output), no update check, no Studio browser pairing |
| `KUBB_HOME`                              | A folder, `~/.kubb` by default | Holds update checks, the telemetry setting, and Studio credentials, state, and log                             |

A provider variable such as `GITHUB_ACTIONS` works like `CI`.

[`kubb studio`](/docs/6.x/reference/commands/studio) also reads these:

| Variable                         | Read by                 | What it does                                                                                |
| -------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------- |
| `KUBB_TOKEN`                     | `build`, `push`         | CI token for `build`, organization API key with `runner:push` for `push`                    |
| `KUBB_RUNNER_ID`                 | `push`                  | Runner that takes the spec without `--runner`                                               |
| `KUBB_BUILD_PATH`                | `start`, `run`, `build` | Folder whose `node_modules` holds `@kubb/build` when the project has none                   |
| `KUBB_STUDIO_PAIRING_CODE`       | `start`, `run`, `pair`  | [Pairs without a browser](/docs/6.x/reference/commands/studio#pair-with-a-code), even in CI |
| `KUBB_STUDIO_CONTROL_PORT`       | `start`                 | Worker loopback port, 1024 to 65535. Default: derived from the project folder               |
| `KUBB_RUNNER_MAX_GENERATIONS`    | `start`, `run`          | Recent generations kept for Studio. Default: `8`                                            |
| `KUBB_RUNNER_MAX_GENERATIONS_MB` | `start`, `run`          | Their size cap in MB. Default: `100`                                                        |

The GitHub Action sets `KUBB_BUILD_PATH` for you.

## Exit codes

| Code  | When                                                                                                                     |
| ----- | ------------------------------------------------------------------------------------------------------------------------ |
| `0`   | The command worked, or a prompt was canceled                                                                             |
| `1`   | The command failed                                                                                                       |
| `2`   | A flag, argument, or environment variable is missing or [invalid](/docs/6.x/reference/diagnostics#kubb-invalid-argument) |
| `3`   | `add`, `update`, or `init` did its work, but a runtime library did not install                                           |
| `130` | Ctrl+C or `SIGINT`. At a prompt, Ctrl+C exits with `0`                                                                   |
| `143` | `SIGTERM`                                                                                                                |
