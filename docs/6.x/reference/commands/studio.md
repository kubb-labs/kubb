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

`kubb studio` connects a project to [Kubb Studio](https://kubb.studio) as a runner, and publishes builds.

- Kubb generates on your machine.
- Studio gets the progress, the file paths, the plugins and options of your config, and what the [permissions](#permissions) allow.

```shell [Usage]
kubb studio [action] [options]
```

> [!TIP]
> New to Kubb Studio? Follow [Connect a project to Kubb Studio](https://kubb.studio/docs/runners/connect-a-project).

## Actions

Without an action, `kubb studio` runs `run`.

| Action        | What it does                                                              | Flags                                                     |
| ------------- | ------------------------------------------------------------------------- | --------------------------------------------------------- |
| `start`       | Pairs if needed, and connects in the [background](#background-connection) | [Connection](#connection) and [permissions](#permissions) |
| `run`         | Does the same, but stays in the terminal                                  | [Connection](#connection) and [permissions](#permissions) |
| `stop`        | Stops the background worker, and keeps its pairing                        | None                                                      |
| `pair`        | Pairs again, without connecting                                           | `--url`, `--no-open`, `--log-level`                       |
| `unpair`      | Stops the worker, and forgets the project's token and key                 | None                                                      |
| `list`        | Lists every paired project on this machine                                | `--json`                                                  |
| `permissions` | Changes the saved permissions, in an interactive terminal                 | None                                                      |
| `build`       | Generates, packs, and uploads a build                                     | [Build](#build), `--config`, `--url`, `--log-level`       |
| `push`        | Sends a spec to a connected runner                                        | [Push](#push), `--config`, `--url`, `--log-level`         |

### Connection

| Flag                        | Default                                     | What it does                                                                 |
| --------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------- |
| `--attach`, `-a`            |                                             | `start` only: stays in this terminal                                         |
| `--detach`, `-d`            |                                             | `run` only: starts the background worker                                     |
| `--config`, `-c <path>`     |                                             | Config file, such as `./kubb.staging.ts`                                     |
| `--url <url>`               | The paired Studio, or `https://kubb.studio` | Studio address. `http://` works only on `localhost`, `127.0.0.1`, or `[::1]` |
| `--no-open`                 |                                             | Does not open the approval page                                              |
| `--log-level`, `-l <level>` | `info`                                      | `silent`, `info`, or `verbose`                                               |

### Permissions {#permissions}

Each `--allow-*` flag grants one permission. All of them are off by default. See the [list of permissions](https://kubb.studio/docs/runners/permissions).

## Examples

```shell [Terminal]
kubb studio start --allow-read --allow-write   # pair if needed, connect in the background
KUBB_TOKEN=<api-key> kubb studio push ./openapi.yaml --runner <runner>
```

## Pairing

The first `start` in a project pairs it:

1. The CLI shows a pairing code, copies it when it can, and opens the approval page.
2. You approve the code in Studio before it expires.
3. The CLI asks which permissions to grant, saves your answers for this folder, and connects.

- In the terminal, press :kbd{value="B"} to move the connection to the background.
- `pair` keeps the saved permissions only for the same runner and URL.
- CI has no browser pairing. Use a [pairing code](#pair-with-a-code) or [`build`](#build).

### Pair with a code {#pair-with-a-code}

An MCP client pairs a runner without the approval page. The [`kubb_start_runner`](https://kubb.studio/docs/integrations/mcp#tools) MCP tool returns a code and this command:

```shell [Terminal]
KUBB_STUDIO_PAIRING_CODE=kubb_pair_... npx kubb studio start --allow-write --allow-read --allow-read-input --allow-config-edit --allow-add --allow-remove --allow-update --allow-input-edit --no-open --url https://kubb.studio
```

- A code works once, for 5 minutes.
- `start`, `run`, and `pair` read it from the environment variable, which keeps it out of the process list.
- The CLI asks nothing, so only flags grant permissions. `--allow-write` is enough to generate.
- The CLI prints the runner ID for the `kubb_generate` tool, and renews the token by itself.

> [!WARNING]
> `--allow-add` and `--allow-update` run your package manager, install scripts included.

A refused code or token gives [`KUBB_STUDIO_REFUSED`](/docs/6.x/reference/diagnostics#kubb-studio-refused) and exit code `1`:

| Studio answers                   | Why                                        | Fix                                                 |
| -------------------------------- | ------------------------------------------ | --------------------------------------------------- |
| `invalid_grant`, `expired_token` | The code is unknown, used, revoked, or old | Ask the MCP client for a new code                   |
| `access_denied`                  | The plan reached its MCP runner limit      | Remove an MCP runner in Studio, or upgrade the plan |

## Background connection {#background-connection}

`start` returns while the worker connects, and prints the path of the worker log. Run `start` and `stop` in the project folder.

| To                                    | Do this                                                                              |
| ------------------------------------- | ------------------------------------------------------------------------------------ |
| Use `run`                             | Stop the worker first. A project has one connection.                                 |
| Change the URL or config              | Restart the worker with the new flags                                                |
| Add a permission                      | Restart the worker with its flag                                                     |
| Remove a permission                   | Run `kubb studio permissions`, then restart without its flag                         |
| Fix `authentication required`         | Run `kubb studio pair`, then `kubb studio start`                                     |
| Connect again after a crash or reboot | Run `kubb studio start`                                                              |
| Use another local port                | Set [`KUBB_STUDIO_CONTROL_PORT`](/docs/6.x/reference/commands#environment-variables) |

- The worker survives a closed terminal, and retries temporary failures.
- The CLI logs the time, command, requester, and result of each run.
- A runner that you stop in Studio keeps its pairing.

`kubb studio list` works from any folder. A `-` marks an unknown value:

```text [Output]
PROJECT          RUNNER    ORG   STUDIO               WORKER     PID    UPTIME
~/code/petstore  runner-1  acme  https://kubb.studio  connected  48213  2h 14m
```

`kubb studio list --json` prints the same projects as one `projects` array, each with its `runnerId`, `studioUrl`, and `worker`. `project` and `organizationSlug` are left out when unknown.

The worker is `starting`, `connected`, `reconnecting`, `authentication required`, or `stopped`.

## Build {#build}

`build` generates, runs the formatter, the linter, and `output.postGenerate`, then uploads the package. [Publish builds from CI](https://kubb.studio/docs/builds/publish-from-ci) covers the setup.

> [!IMPORTANT]
> A build needs:
>
> - The project's CI token in `KUBB_TOKEN`, also on your machine.
> - `@kubb/build` at the same version as `kubb`: `npm i -D @kubb/build`.

| Flag                          | Default  | What it does                                                             |
| ----------------------------- | -------- | ------------------------------------------------------------------------ |
| `--id <id>`                   | Detected | Stable [CI runner identity](#ci-runner-identity)                         |
| `--base-id <id>`              | Detected | The `--id` of another CI runner to compare with, such as the base branch |
| `--package-version <version>` |          | Exact version, new and higher than the last release                      |
| `--bump <part>`               |          | Raises the last release: `patch`, `minor`, or `major`                    |
| `--json`                      | `false`  | Prints the [result](#build-output) as JSON                               |

### Package version {#package-version}

Studio names the package after the project, and takes the first version it finds:

1. `--package-version`.
2. `--bump`.
3. `version` in the nearest `package.json` at or above the config's folder. A project with date versions skips it.
4. A patch bump of the last release, or the next date version.

| Build                                     | Version                                          | Expires      |
| ----------------------------------------- | ------------------------------------------------ | ------------ |
| Release                                   | From the list above                              | Never        |
| Prerelease                                | From `--package-version`, such as `2.0.0-beta.1` | After 7 days |
| Pull request on GitHub Actions            | Always a prerelease, such as `1.0.29-pr.42.186`  | After 7 days |
| Pull or merge request on another provider | A release, unless you pass a prerelease          | As above     |

`build` fails when the version exists, is not higher than the last release, or when the tarball is over 50 MB.

### Build output {#build-output}

`--json` prints one object. Installing a build needs an [npm token](https://kubb.studio/docs/integrations/tokens).

::collapsible{name="the fields of --json"}

:::field-group

::::field{name="id, name, version, integrity" type="string"}
The build and its package.
::::

::::field{name="url" type="string"}
Installs the latest release, or for a pull request preview, that version.
::::

::::field{name="buildIdUrl" type="string"}
Installs this build.
::::

::::field{name="versionUrl" type="string"}
Installs this version, when the build has a name and a version.
::::

::::field{name="expiresAt" type="string"}
`9999-12-31T00:00:00.000Z` for a release, which never expires.
::::

::::field{name="runnerUrl, number, webUrl"}
The runner page, the build number, and the build page. Studio can leave out the last two.
::::

::::field{name="changes" type="object"}
The comparison with the previous build of the same pull request or branch: `base`, and the paths in `added`, `modified`, and `deleted`.
::::

::::field{name="branchChanges" type="object"}
The same, against the `--base-id` runner or the base branch. `branch` names that runner. `baseFound` is `false` when it does not exist yet.
::::

:::

::

A failed run prints `{ "status": "failed", "diagnostics": [...] }`. Each diagnostic has a `code`, `severity`, and `message`, and can have a `title`, `cause`, `location`, `help`, and `docsUrl`. `push --json` does the same.

### CI runner identity {#ci-runner-identity}

The identity decides which builds Studio compares.

| Where                         | `--id`                                             | `--base-id`                   |
| ----------------------------- | -------------------------------------------------- | ----------------------------- |
| GitHub Actions, GitLab CI     | Detected, one per branch and pull or merge request | Detected                      |
| Bitbucket Pipelines, CircleCI | Detected                                           | Pass it                       |
| Other CI providers            | Pass a stable one per branch or pull request       | Pass the base branch's `--id` |
| Outside CI                    | One per machine and config folder                  | Pass it                       |

- With your own `--id`, also pass `--base-id`, or the result has no `branchChanges`.
- A CI runner stays in the project it first built. The token of another project fails with 409.

## Push {#push}

`push [spec]` sends a spec file to a connected runner. The runner saves it, points its `kubb.config.ts` at it, and generates. Without a path, it sends the `input` file of your config.

> [!CAUTION]
> A push overwrites two things on the runner:
>
> - The spec file: `openapi.yaml` or `openapi.json`. A named entry, or an index above 0, writes `openapi-<entry>.yaml` or `.json`.
> - The `input` line of `kubb.config.ts`.

| Flag                | Default            | What it does                                            |
| ------------------- | ------------------ | ------------------------------------------------------- |
| `--runner <runner>` | `KUBB_RUNNER_ID`   | Runner ID, or a slug such as `perky-rules-tease`        |
| `--entry <name>`    | The runner's first | Name or index of the `defineConfig` entry to run        |
| `--json`            | `false`            | Prints `id`, `status`, `queuePosition`, and `runnerUrl` |

A push needs:

- An organization `api` key with `runner:push` in `KUBB_TOKEN`. A CI key does not work.
- A runner that allows it: `--allow-input-edit` for the CLI, `KUBB_RUNNER_ALLOW_INPUT_EDIT=true` for Docker. A managed runner always does.
- A file of up to 2 MB, not a URL or a git repository.

| Status | The runner                                  |
| ------ | ------------------------------------------- |
| `404`  | Does not exist, or belongs to an MCP client |
| `409`  | Does not allow a push                       |
| `503`  | Is offline                                  |

`push` exits once the run is queued. When the runner is busy, it retries for up to 5 minutes.

## Plugins in Studio {#plugins-in-studio}

Studio reads its plugin list and option forms from [extension manifests](/docs/6.x/reference/kit/manifest). Every runner can run:

- `@kubb/plugin-*` packages.
- Installed packages with `kind: "plugin"` in their manifest. A registry entry is not needed.

To add one, install it and reconnect. In the Docker runner, set `KUBB_RUNNER_ALLOW_ADD=true` and add it in Studio. In the browser sandbox, add it in Studio.

## Exit codes

| Code         | When                                                              |
| ------------ | ----------------------------------------------------------------- |
| `0`          | The action worked, or the connection moved to the background      |
| `1`          | The action failed                                                 |
| `2`          | A flag or environment variable is missing or invalid              |
| `130`, `143` | Ctrl+C, `SIGINT`, or `SIGTERM` ended a connection in the terminal |

## Less common cases {#less-common-cases}

::accordion

:::accordion-item{label="Which host does build upload to?"}
The `--url` host with `api.` in front, such as `https://api.kubb.studio`, or the same origin on `localhost`. The upload fails when Studio does not store the build within 5 minutes.
:::

:::accordion-item{label="What does the runner tell Studio about my extensions?"}
Each extension with a valid `kubb-extension.json` from:

- `dependencies` and `devDependencies` in `package.json`.
- The imports of `kubb.config.ts`.
- The extension bundled with `kubb`: `@kubb/adapter-oas`.

An extension without a manifest shows without option fields.
:::

:::accordion-item{label="How do edits in Studio change my config?"}
When you generate, Studio's edits merge over the options in `kubb.config.ts` for that run. A `null` value unsets an option, so its default applies.
:::

:::accordion-item{label="Where does the CLI keep its credentials?"}
In [`KUBB_HOME`](/docs/6.x/reference/commands#environment-variables), `~/.kubb` by default, with the worker state and log.

- There is one pairing per project: the folder of its Kubb config, or else the current folder.
- A connected CLI renews its token daily, so it does not pair again.
- Pairing also creates a key that never leaves the machine.
- With the optional package `@napi-rs/keyring` installed next to `kubb`, the token and that key go in the system keychain: macOS Keychain, Windows Credential Manager, or Secret Service on Linux. Install it, then pair again.
- Without that package or without a keychain, such as in Docker or over SSH, they go in a file in `KUBB_HOME`. On macOS and Linux, only you can read it.
- A session that cannot reach the keychain that holds the token, such as SSH into your desktop, pairs again and keeps its token in that file.
- `unpair` says so when the keychain did not answer and may still hold the token or the key. Run it again from a session that can reach the keychain.
:::

:::accordion-item{label="What happens to a running generation when I stop?"}
`stop` waits for it to clean up. An interrupted run does not start again.
:::

::
