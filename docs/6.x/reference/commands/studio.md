---
layout: doc
title: kubb studio - Connect a project to Kubb Studio
description: Command reference for kubb studio. Start and stop a project's connection to Kubb Studio, pair it, manage permissions, and publish CI builds.
outline:
  - 2
  - 3
order: 9
navigation:
  title: kubb studio
  icon: i-iconoir-cube
---

# kubb studio

`kubb studio` connects a project to [Kubb Studio](https://kubb.studio) as a runner and publishes builds. The CLI generates locally. It sends Studio the progress, the file paths, the plugins and options of your config, and what the [permissions](#permissions) allow. See [Connect a project to Kubb Studio](https://kubb.studio/docs/runners/connect-a-project) for a walkthrough.

```shell [Usage]
kubb studio [action] [options]
```

## Actions

Without an action, `kubb studio` runs `run`.

| Action        | What it does                                                                                       |
| ------------- | -------------------------------------------------------------------------------------------------- |
| `start`       | Pairs when needed, then connects in the [background](#background-connection), like `docker start`. |
| `run`         | Like `start`, but stays in the terminal, like `docker run`.                                        |
| `stop`        | Stops the background worker and keeps its pairing.                                                 |
| `pair`        | Pairs again without connecting. Saved permissions carry over only for the same runner and URL.     |
| `unpair`      | Stops the worker and forgets this project's token.                                                 |
| `list`        | Lists every paired project on this machine.                                                        |
| `permissions` | Changes saved permissions without pairing again. Needs an interactive terminal.                    |
| `build`       | Generates, packs, and uploads a [build](#build), then exits.                                       |
| `push`        | Sends an OpenAPI spec to a connected runner, which saves it and generates. See [Push](#push).      |

## Options

`start` and `run` take the connection and permission flags. `pair` uses only `--url`, `--no-open`, and `--log-level`. `build` and `push` take `--config`, `--url`, `--log-level`, and their own flags. The other actions take none.

### Connection

| Flag                        | Default                                                        | What it does                                                         |
| --------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------- |
| `--attach`, `-a`            |                                                                | `start` only. Stays in this terminal.                                |
| `--detach`, `-d`            |                                                                | `run` only. Starts the background worker.                            |
| `--config`, `-c <path>`     |                                                                | Config file path, such as `./kubb.staging.ts`                        |
| `--url <url>`               | The Studio the project paired with, else `https://kubb.studio` | Plain `http://` works only for `localhost`, `127.0.0.1`, or `[::1]`. |
| `--no-open`                 |                                                                | Skips opening the approval page.                                     |
| `--log-level`, `-l <level>` | `info`                                                         | `silent`, `info`, or `verbose`                                       |

### Permissions {#permissions}

Each `--allow-*` flag grants one permission and is off by default. [Permissions](https://kubb.studio/docs/runners/permissions) lists every flag and how to turn one off.

## Examples

```shell [Terminal]
kubb studio start --allow-read --allow-write   # pair if needed, connect in the background
KUBB_TOKEN=<api-key> kubb studio push ./openapi.yaml --runner <runner>
```

## Pairing

When the project has no pairing, `start` shows a pairing code and opens the approval page in Studio. Approve the code before it expires. The CLI copies it with `pbcopy`, `clip.exe`, `xclip`, or `wl-copy` when one is available, then asks which permissions to grant and connects.

- Permission prompts start unchecked, and the answers are saved per project folder.
- Each run logs its time, command, requester, and result.
- In an attached session, `b` moves the connection to the background worker.
- In CI, the CLI refuses a browser pairing and needs stored credentials, a [pairing code](#pair-with-a-code), or [`build`](#build).

### Pair with a code {#pair-with-a-code}

A runner that an MCP client starts pairs without a person approving it. The [`kubb_start_runner`](https://kubb.studio/docs/integrations/mcp#tools) MCP tool returns a one-time code and this command:

```shell [Terminal]
KUBB_STUDIO_PAIRING_CODE=kubb_pair_... npx kubb studio start --allow-write --allow-read --allow-read-input --allow-config-edit --allow-add --allow-remove --allow-update --allow-input-edit --no-open --url https://kubb.studio
```

- `start`, `run`, and `pair` read the code from `KUBB_STUDIO_PAIRING_CODE`, which keeps it out of the process list. The CLI never logs it.
- A code works once and lasts 5 minutes. The CLI never resends it, even after a refusal.
- No browser opens and no prompt asks. Only flags grant permissions. `--allow-write` alone can generate. The rest let the MCP client read the output and edit `kubb.config.ts` and its extensions. An install or update runs the package manager, install scripts included.
- The token lasts an hour. The CLI refreshes it at a random point between 70 and 85 percent of that time.
- Pairing again from the same person, MCP client, and project folder gets the same runner and a new token.
- Once the worker starts, the CLI prints the runner ID for `kubb_generate`.

When Studio refuses the code, or later rejects the token, the CLI prints [`KUBB_STUDIO_REFUSED`](/docs/6.x/reference/diagnostics#kubb-studio-refused) and exits with code `1`. It also forgets a rejected token. A background worker writes the message to its log.

| Studio answers                   | Why                                                          | Fix                                                  |
| -------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------- |
| `invalid_grant`, `expired_token` | The code is unknown, used, revoked, or older than 5 minutes. | Ask the MCP client for a new code.                   |
| `access_denied`                  | The plan reached its MCP runner limit.                       | Remove an MCP runner in Studio, or upgrade the plan. |

## Background connection {#background-connection}

Run `start` and `stop` inside the project folder. `start` prints the worker log path and returns while the worker connects. A worker is `starting`, `connected`, `reconnecting`, `authentication required`, or `stopped`. One worker owns a project, so stop it before `run`.

- The worker survives a closed terminal and retries temporary failures. Restart it after a crash or reboot.
- At `authentication required`, run `kubb studio pair`, then `kubb studio start`.
- To change the URL or config, or add permissions, restart the worker with new flags. Flags only add: to remove a permission, run `kubb studio permissions`, then restart without its flag.
- The worker listens on a loopback port derived from the project folder. When that port is taken, set [`KUBB_STUDIO_CONTROL_PORT`](/docs/6.x/reference/commands#environment-variables).
- Studio can stop a runner from the runner page. The `kubb_stop_runner` MCP tool stops only a runner that the same MCP client paired. The runner keeps its pairing.

`kubb studio list` shows one row per paired project, from any folder:

```text [Output]
PROJECT          RUNNER    ORG   STUDIO               WORKER     PID    UPTIME
~/code/petstore  runner-1  acme  https://kubb.studio  connected  48213  2h 14m
```

A `-` marks an unknown value, such as the folder of a project paired before Kubb 5.35.0 without saved permissions.

## Build {#build}

`build` generates like `kubb generate`, runs the formatter, the linter, and `output.postGenerate`, then uploads the package and exits. It signs in with the project's CI token in `KUBB_TOKEN`, locally too, and the build goes to that project. [Publish Kubb Studio builds from CI](https://kubb.studio/docs/builds/publish-from-ci) covers the setup.

> [!IMPORTANT]
> `build` compiles the package with `@kubb/build`. Add it with `npm i -D @kubb/build`, at the same version as `kubb`.

| Flag                          | Default  | What it does                                                                                                             |
| ----------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------ |
| `--id <id>`                   | Detected | Stable [CI runner identity](#ci-runner-identity)                                                                         |
| `--base-id <id>`              | Detected | Another CI runner's `--id` to also compare with, such as the base branch's                                               |
| `--package-version <version>` |          | Exact version. It must be valid semver, new, and higher than the last release. A prerelease such as `2.0.0-beta.1` works |
| `--bump <part>`               |          | `patch`, `minor`, or `major`: raises the last release                                                                    |
| `--json`                      | `false`  | Prints the [result](#build-output) as one JSON object                                                                    |

Studio names the package after the project. Tarballs over 50 MB are refused. The version is the first of:

1. `--package-version`.
2. `--bump`.
3. `version` in the nearest `package.json` at or above the config's folder. A project with date versions ignores it. The build fails when that version exists or is not higher than the last release.
4. A patch bump of the last release, or the next date version.

A pull request build on GitHub Actions gets a prerelease such as `1.0.29-pr.42.186` instead, and ignores `--package-version` and `--bump`. On another provider, a merge or pull request build is a release unless you pass a prerelease to `--package-version`. When Studio refuses the version, such as `--bump` with date versions, `build` exits with its message.

### Build output {#build-output}

`--json` prints `id`, `name`, `version`, `integrity`, `url`, `buildIdUrl`, `expiresAt`, and `runnerUrl`. `url` installs the latest release, or a pull request preview's own version, and `buildIdUrl` this build. A preview, which is a pull request build or a prerelease, expires after seven days. A release never expires, so its `expiresAt` is `9999-12-31T00:00:00.000Z`. Installing needs a separate [npm token](https://kubb.studio/docs/integrations/tokens).

| Optional field     | Holds                                                                                                                                                                                                                                        |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `versionUrl`       | The install URL of this version, when the build has a name and a version.                                                                                                                                                                    |
| `number`, `webUrl` | The build number and its Studio page, shown in the summary when Studio sends them.                                                                                                                                                           |
| `changes`          | The comparison with the previous build on the same pull request or branch: the `base` build and the paths in `added`, `modified`, and `deleted`.                                                                                             |
| `branchChanges`    | The same, against the latest build of the `--base-id` runner, or of the pull or merge request's base branch. `branch` names that runner. `baseFound` is `false` when it does not exist yet, and `true` when it has no build of this package. |

A failed run prints `{ "status": "failed", "diagnostics": [...] }` and exits with `1`, or with `2` for a missing token or an invalid flag. Each diagnostic has a `code`, `severity`, and `message`, and can have a `title`, `cause`, `location`, `help`, and `docsUrl`. `push --json` prints a failure the same way.

### CI runner identity {#ci-runner-identity}

| Where                         | `--id`                                                        | `--base-id`                   |
| ----------------------------- | ------------------------------------------------------------- | ----------------------------- |
| GitHub Actions, GitLab CI     | Detected: one runner per branch and per pull or merge request | Detected                      |
| Bitbucket Pipelines, CircleCI | Detected                                                      | Pass it                       |
| Other CI providers            | Pass a stable one per branch or pull request                  | Pass the base branch's `--id` |
| Outside CI                    | One per machine and config folder, named after both           | Pass it                       |

- `--id` turns off `--base-id` detection, so pass both to get `branchChanges`.
- A GitLab merge request build records the source branch's head commit.
- A CI runner stays in the project it first built. A token for another project with the same `--id` fails with 409.

## Push {#push}

`push [spec]` sends a spec file to a connected runner, which saves it, points its `kubb.config.ts` at it, and generates. Without a path, it sends the config's `input` file. Studio stores nothing.

> [!CAUTION]
> A push overwrites the runner's spec file and the `input` line of its `kubb.config.ts`. The file is `openapi.yaml`, or `openapi.json` for JSON. A named entry, or an index above 0, writes `openapi-<entry>.yaml` or `.json`.

| Flag                | Default            | What it does                                                                 |
| ------------------- | ------------------ | ---------------------------------------------------------------------------- |
| `--runner <runner>` | `KUBB_RUNNER_ID`   | The runner that takes the spec, by ID or by slug such as `perky-rules-tease` |
| `--entry <name>`    | The runner's first | The `defineConfig` entry to change and run, by name or index                 |
| `--json`            | `false`            | Prints `id`, `status`, `queuePosition`, and `runnerUrl` as one JSON object   |

- `KUBB_TOKEN` must hold an organization `api` key with `runner:push`. A CI key does not work.
- A CLI runner needs `--allow-input-edit`, and a Docker runner `KUBB_RUNNER_ALLOW_INPUT_EDIT=true`. A managed runner allows it already. A runner that does not allow it fails with status 409, an unknown or MCP runner with 404, and an offline runner with 503.
- Studio accepts only a file of up to 2 MB, not a URL or git repository.
- `push` exits once the run is queued. A busy Docker or CLI runner saves the spec, and `push` retries the run for up to 5 minutes.

## Plugins in Studio {#plugins-in-studio}

Studio builds its plugin list and option forms from [extension manifests](/docs/6.x/reference/kit/manifest). A third-party plugin needs no registry entry: install it, with a manifest that has `kind: "plugin"`, then reconnect.

| Runner                           | Plugins it can run                                                                    |
| -------------------------------- | ------------------------------------------------------------------------------------- |
| `kubb studio` on a local machine | `@kubb/plugin-*` packages, and installed packages whose manifest has `kind: "plugin"` |
| Docker runner                    | The same, from its image or added in Studio with `KUBB_RUNNER_ALLOW_ADD=true`         |
| Browser sandbox                  | The same, from its image or added in Studio                                           |

Every runner refuses other packages before importing, and config edits follow the same rule. It calls the factory the manifest names in `export`. A registry plugin the runner cannot run shows as not installed, with a `kubb add <id>` hint.

## Exit codes

| Code         | When                                                                                                         |
| ------------ | ------------------------------------------------------------------------------------------------------------ |
| `0`          | The action succeeds, or `b` hands the connection to the background worker.                                   |
| `1`          | The action fails.                                                                                            |
| `2`          | A flag or environment variable is missing or invalid, such as an unset `KUBB_TOKEN` for `kubb studio build`. |
| `130`, `143` | Ctrl+C, `SIGINT`, or `SIGTERM` disconnects a connection that runs in the terminal.                           |

## Less common cases {#less-common-cases}

### Build upload {#studio-ci-builds}

`build` uploads to the `--url` host with `api.` in front, such as `https://api.kubb.studio`, or to the same origin on `localhost`. The CLI waits until Studio stores the build, and fails when storing fails or after 5 minutes.

### Studio runner {#studio-runner}

On connect, the runner reports each extension with a valid `kubb-extension.json` from the `dependencies` and `devDependencies` in `package.json`, the packages `kubb.config.ts` imports, and the extensions bundled with `kubb`: `@kubb/adapter-oas` and `@kubb/plugin-barrel`.

- The config's adapter gets a settings form from the `options` in its manifest. An extension without a manifest is listed without fields.
- On generate, Studio's edits merge over the options in `kubb.config.ts`. A `null` value unsets an option for that run, so its default applies.

### Studio credentials {#studio-credentials}

Credentials, worker state, and the worker log live in [`KUBB_HOME`](/docs/6.x/reference/commands#environment-variables), `~/.kubb` by default. A worker log that reaches 1 MiB moves to `worker.log.1`.

- The CLI keeps one pairing per project: the folder of the Kubb config found like `kubb generate` does, or else the current folder.
- A connected CLI renews its token daily, so it does not pair again.
- Pairing also creates a key that never leaves the machine. It goes in the system keychain (macOS Keychain, Windows Credential Manager, or Secret Service on Linux), or next to the token when no keychain allows access, such as in CI or a container. `kubb studio pair` adds one to a project paired with an earlier release.
- `stop` waits for a running generation to clean up. An interrupted run does not start again.
