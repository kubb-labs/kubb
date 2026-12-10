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

The `kubb` CLI generates code from a [configuration](/docs/5.x/reference/configuration) and manages extensions from the [extension registry](/extensions).

```shell [Terminal]
kubb <command> [options]
```

`kubb` alone runs `kubb generate`. `kubb --help` lists every command and the `generate` options.

## Commands

| Command                                                          | What it does                                                    |
| ---------------------------------------------------------------- | --------------------------------------------------------------- |
| [`kubb init`](/docs/5.x/reference/commands/init)                 | Set up a config, install plugins, and run the first generation. |
| [`kubb generate [input]`](/docs/5.x/reference/commands/generate) | Generate code from `kubb.config.ts`. The default command.       |
| [`kubb validate <input>`](/docs/5.x/reference/commands/validate) | Check a spec without generating.                                |
| [`kubb add [ids...]`](/docs/5.x/reference/commands/add)          | Install plugins, adapters, or parsers from the registry.        |
| [`kubb update [ids...]`](/docs/5.x/reference/commands/update)    | Update installed extensions to the version the registry pins.   |
| [`kubb list`](/docs/5.x/reference/commands/list)                 | List installed extensions and available updates.                |
| [`kubb search <query>`](/docs/5.x/reference/commands/search)     | Find plugins, adapters, or parsers in the registry by words.    |
| [`kubb remove [ids...]`](/docs/5.x/reference/commands/remove)    | Remove plugins or parsers from the config and uninstall them.   |
| [`kubb studio [action]`](/docs/5.x/reference/commands/studio)    | Connect the project to Kubb Studio.                             |
| [`kubb self-update`](/docs/5.x/reference/commands/self-update)   | Update the Kubb CLI to the latest version.                      |

## Extension commands {#extension-commands}

`kubb add`, `kubb update`, `kubb list`, and `kubb remove` share these rules. `kubb search` reads the same registry and project files, but takes no ids.

### Registry ids {#ids}

- An id is `<owner>/<slug>`, such as `acme/plugin-graphql`.
- A bare `<slug>`, such as `plugin-zod`, means `kubb-labs/<slug>`.
- Both parts use lowercase letters and digits joined by single hyphens. Any other shape is an error.
- For an unknown id, `add` and `remove` print `No extension named <id>` and up to three close ids.

### Versions and compatibility {#versions}

| Pinned to        | Installs as                      |
| ---------------- | -------------------------------- |
| An npm version   | `<package>@<version>`            |
| A GitHub release | `github:<owner>/<repo>#<commit>` |

`add` and `update` refuse an extension that does not support the installed Kubb or Node.js version.

### Project files {#project-files}

| What                 | Where the commands find it                                                                                                                                                                                                                                                                              |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Installed extensions | `dependencies` and `devDependencies` in the `package.json` of the current folder.                                                                                                                                                                                                                       |
| Config file          | `--config`, or the search in [How Kubb loads a config](/docs/5.x/reference/configuration#how-kubb-loads-a-config). With several config entries, `add` and `remove` edit the first one.                                                                                                                  |
| Package manager      | The `packageManager` field in `package.json`, then a lockfile, else `npm`. Supports `npm`, `pnpm`, `yarn`, and `bun`. `add`, `init`, and `update` install extensions as dev dependencies and a plugin's [runtime libraries](/docs/5.x/reference/commands/add#add-runtime-dependencies) as dependencies. |

## Global flags

| Flag        | Alias | Default | What it does                                            |
| ----------- | ----- | ------- | ------------------------------------------------------- |
| `--help`    | `-h`  | `false` | Print the help of a command, such as `kubb add --help`. |
| `--version` | `-v`  | `false` | Print the CLI version.                                  |

## Environment variables

| Variable                         | Read by                                             | What it does                                                                                                                                                                                                                          |
| -------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `KUBB_DISABLE_TELEMETRY`         | every command                                       | `1` or `true` turns off anonymous telemetry and its notice.                                                                                                                                                                           |
| `DO_NOT_TRACK`                   | every command                                       | Same as `KUBB_DISABLE_TELEMETRY`.                                                                                                                                                                                                     |
| `KUBB_DEBUG`                     | every command                                       | `1` or `true` turns on source maps in stack traces. Slows startup.                                                                                                                                                                    |
| `CI`                             | every command                                       | Any value except `false` or `0` marks a CI run: plain output, no update check, and no Studio browser pairing, though a `KUBB_STUDIO_PAIRING_CODE` still pairs. `GITHUB_ACTIONS`, `GITLAB_CI`, and other provider variables count too. |
| `KUBB_HOME`                      | every command                                       | Folder for the update check and Studio credentials, worker state, and log. Default: `~/.kubb`.                                                                                                                                        |
| `KUBB_REGISTRY`                  | `init`, `add`, `update`, `list`, `search`, `remove` | Registry base URL. Use `https://`, or `http://` only for `localhost`, `127.0.0.1` or `[::1]`. Default: `https://kubb.dev/registry`.                                                                                                   |
| `KUBB_TOKEN`                     | `studio build`, `studio push`                       | The project's CI token for `studio build`, or an organization API key with `runner:push` for `studio push`.                                                                                                                           |
| `KUBB_RUNNER_ID`                 | `studio push`                                       | Runner that takes the spec when `--runner` is not passed.                                                                                                                                                                             |
| `KUBB_BUILD_PATH`                | `studio build`, `studio`                            | Folder to load `@kubb/build` from when the project has none installed. Kubb looks in its `node_modules`. The GitHub Action sets it.                                                                                                   |
| `KUBB_STUDIO_PAIRING_CODE`       | `studio start`, `studio run`, `studio pair`         | One-time pairing code from the `kubb_pair_runner` MCP tool. Pairs without a browser. See [Pair with a code](/docs/5.x/reference/commands/studio#pair-with-a-code).                                                                    |
| `KUBB_STUDIO_CONTROL_PORT`       | `studio start`                                      | Loopback port of the background worker, from 1024 to 65535, for when the default port is taken. Default: a port derived from the project folder.                                                                                      |
| `KUBB_RUNNER_MAX_GENERATIONS`    | `studio`                                            | How many recent generations the runner keeps for Studio. Default: `8`.                                                                                                                                                                |
| `KUBB_RUNNER_MAX_GENERATIONS_MB` | `studio`                                            | Size cap in MB for those generations. Default: `100`.                                                                                                                                                                                 |

## Exit codes

Every command uses these codes. Each command page says when, and lists its exceptions, such as a canceled prompt.

| Code  | When                                                                                                                                                                            |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`   | The command succeeds.                                                                                                                                                           |
| `1`   | The command fails.                                                                                                                                                              |
| `2`   | A flag, argument, or environment variable is missing or invalid, such as an unknown flag. See [`KUBB_INVALID_ARGUMENT`](/docs/5.x/reference/diagnostics#kubb-invalid-argument). |
| `130` | Ctrl+C or `SIGINT` stops the command.                                                                                                                                           |
| `143` | `SIGTERM` stops the command.                                                                                                                                                    |

`2` keeps `1` free for [`kubb generate --check`](/docs/5.x/reference/commands/generate#exit-codes) to mean "out of date".
