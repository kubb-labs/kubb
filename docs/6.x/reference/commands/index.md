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

| Command                                                             | What it does                                |
| ------------------------------------------------------------------- | ------------------------------------------- |
| [`kubb init`](/docs/6.x/reference/commands/init)                    | Set up a config and plugins, then generate. |
| [`kubb generate [input]`](/docs/6.x/reference/commands/generate)    | Generate code from `kubb.config.ts`.        |
| [`kubb validate <input>`](/docs/6.x/reference/commands/validate)    | Check a spec without generating.            |
| [`kubb add [ids...]`](/docs/6.x/reference/commands/add)             | Install extensions from the registry.       |
| [`kubb update [ids...]`](/docs/6.x/reference/commands/update)       | Update extensions to the pinned version.    |
| [`kubb remove [ids...]`](/docs/6.x/reference/commands/remove)       | Remove plugins and uninstall them.          |
| [`kubb studio [action]`](/docs/6.x/reference/commands/studio)       | Connect the project to Kubb Studio.         |
| [`kubb telemetry [action]`](/docs/6.x/reference/commands/telemetry) | Show, enable, or disable telemetry.         |

## Extension commands {#extension-commands}

`add`, `update`, and `remove` share these rules.

### Registry ids {#ids}

An id is `<owner>/<slug>`, such as `acme/plugin-graphql`. A bare `<slug>` means `kubb-labs/<slug>`. Both parts are lowercase letters and digits joined by single hyphens. For an unknown id, `add` and `remove` print `No extension named <id>` and up to three close ids.

### Versions {#versions}

An npm pin installs as `<package>@<version>`, a GitHub release pin as `github:<owner>/<repo>#<commit>`. `add` and `update` refuse extensions incompatible with the installed Kubb or Node.js.

The registry pins stable versions. On a Kubb prerelease, such as `6.0.0-beta.1`, `init`, `add`, and `update` install each `@kubb/*` extension from the npm tag with the same name, here `beta`. They use the pin when that version is older or does not support your Kubb.

### Project files {#project-files}

| What                 | Where the commands find it                                                                                                                                                                                                        |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Installed extensions | `dependencies` and `devDependencies` in the current folder's `package.json`.                                                                                                                                                      |
| Config file          | `--config`, or [the config search](/docs/6.x/reference/configuration#how-kubb-loads-a-config). With several entries, `add` and `remove` edit the first.                                                                           |
| Package manager      | `npm`, `pnpm`, `yarn`, or `bun`, from `packageManager`, a lockfile, or the `npm` default. Extensions install as dev dependencies, [runtime libraries](/docs/6.x/reference/commands/add#add-runtime-dependencies) as dependencies. |

## Global flags

| Flag        | Alias | What it does                                   |
| ----------- | ----- | ---------------------------------------------- |
| `--help`    | `-h`  | Print help. `kubb --help` lists every command. |
| `--version` | `-v`  | Print the CLI version.                         |

## Environment variables

| Variable                         | Read by                       | What it does                                                                                                                            |
| -------------------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `KUBB_DISABLE_TELEMETRY`         | all                           | `1` or `true` turns off telemetry and its notice. `DO_NOT_TRACK` does the same.                                                         |
| `KUBB_TELEMETRY_DEBUG`           | all                           | `1` or `true` prints the [telemetry](/docs/6.x/reference/telemetry#see-what-is-sent) payload to stderr and sends nothing.               |
| `KUBB_DEBUG`                     | all                           | `1` or `true` adds source maps to stack traces. Slows startup.                                                                          |
| `CI`                             | all                           | Any value but `false` or `0`, or a provider variable such as `GITHUB_ACTIONS`: plain output, no update check or Studio browser pairing. |
| `KUBB_HOME`                      | all                           | Folder for update checks, the telemetry setting, and Studio credentials, state, and log. Default: `~/.kubb`.                            |
| `KUBB_TOKEN`                     | `studio build`, `studio push` | CI token for `build`, or an organization API key with `runner:push` for `push`.                                                         |
| `KUBB_RUNNER_ID`                 | `studio push`                 | Runner that takes the spec without `--runner`.                                                                                          |
| `KUBB_BUILD_PATH`                | `studio`, `studio build`      | Folder whose `node_modules` holds `@kubb/build` when the project has none. The GitHub Action sets it.                                   |
| `KUBB_STUDIO_PAIRING_CODE`       | `studio start`, `run`, `pair` | [Pairs without a browser](/docs/6.x/reference/commands/studio#pair-with-a-code), even in CI.                                            |
| `KUBB_STUDIO_CONTROL_PORT`       | `studio start`                | Worker loopback port, 1024 to 65535. Default: derived from the project folder.                                                          |
| `KUBB_RUNNER_MAX_GENERATIONS`    | `studio`                      | Recent generations kept for Studio. Default: `8`.                                                                                       |
| `KUBB_RUNNER_MAX_GENERATIONS_MB` | `studio`                      | Their size cap in MB. Default: `100`.                                                                                                   |

## Exit codes

| Code  | When                                                                                                                                                   |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `0`   | Success.                                                                                                                                               |
| `1`   | Failure.                                                                                                                                               |
| `2`   | A flag, argument, or environment variable is missing or invalid. See [`KUBB_INVALID_ARGUMENT`](/docs/6.x/reference/diagnostics#kubb-invalid-argument). |
| `130` | Ctrl+C or `SIGINT`.                                                                                                                                    |
| `143` | `SIGTERM`.                                                                                                                                             |
