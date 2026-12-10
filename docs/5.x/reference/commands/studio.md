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

`kubb studio start` connects a project to [Kubb Studio](https://kubb.studio), and pairs the machine first when it has no pairing. The CLI generates on the local machine and sends progress and file paths to Studio. [Permissions](#permissions) share more, such as `--allow-read` for file contents.

```shell [Terminal]
kubb studio start    # in the background, like docker start
kubb studio run      # in this terminal, like docker run, for CI and containers
kubb studio stop
```

`start` runs in the background, and `--attach`, or `-a`, keeps it in the terminal. `run` stays in the terminal, and `--detach`, or `-d`, sends it to the background. `kubb studio` alone runs `run`.

## Pair the machine

When the project has no pairing, `start` pairs the machine first. `kubb studio pair` does only this step:

```mermaid
sequenceDiagram
  participant CLI as kubb studio start
  participant You
  participant Studio
  CLI->>You: Show pairing code and page
  You->>Studio: Approve the code
  Studio-->>CLI: Token
  CLI->>You: Ask which permissions to grant
  CLI->>Studio: Connect
  Studio->>CLI: Generation runs
```

- Approve the code before it expires. The CLI copies it with `pbcopy`, `clip.exe`, `xclip`, or `wl-copy` when one is available.
- The permission list starts unchecked. The CLI saves the answers per project folder.
- Each run logs one line: time, command, requester, and result. Steps and diagnostics stay in Studio.
- In an attached session, press `b` to move it to the background worker.

## Pair with a code {#pair-with-a-code}

A runner that an MCP client starts pairs without a person approving it. The `kubb_pair_runner` MCP tool returns a one-time code and the command to run:

```shell [Terminal]
KUBB_STUDIO_PAIRING_CODE=kubb_pair_... npx kubb studio start --allow-write --allow-read --allow-read-input --allow-config-edit --allow-add --allow-remove --allow-update --allow-input-edit --no-open --url https://kubb.studio
```

- `start` and `pair` redeem the code from `KUBB_STUDIO_PAIRING_CODE` instead of showing one. The environment keeps it out of the process list, and the CLI never logs it.
- A code works once and lasts 5 minutes. The CLI never resends it, even after a refusal.
- Only flags grant permissions, and the CLI asks no questions. `--allow-write` alone is enough to generate. The rest let the MCP client read the output and edit `kubb.config.ts` and its extensions. An install or update runs the package manager, install scripts included.
- No browser opens, with or without `--no-open`.
- The token lasts an hour. The CLI refreshes it at a random point between 70 and 85 percent of that time.
- Pairing again from the same person, MCP client, and project folder gets the same runner and a new token.
- Once the worker starts, the CLI prints the runner ID. The MCP client passes it to `kubb_generate`.

When Studio refuses the code, the CLI prints why as [`KUBB_STUDIO_REFUSED`](/docs/5.x/reference/diagnostics#kubb-studio-refused) and exits with code `1`:

| Studio answers  | Why                                                        | What to do                                          |
| --------------- | ---------------------------------------------------------- | --------------------------------------------------- |
| `invalid_grant` | The code is unknown or used, or its connection was revoked | Ask the MCP client for a new code                   |
| `expired_token` | The code is older than 5 minutes                           | Ask the MCP client for a new code                   |
| `access_denied` | The plan reached its MCP runner limit                      | Remove an MCP runner in Studio, or upgrade the plan |

When Studio later rejects the token of a runner paired with a code, the CLI forgets the token and exits with `KUBB_STUDIO_REFUSED`. Ask the MCP client for a new code.

## Actions

The first argument picks the action. Without one, `kubb studio` runs `run`.

| Action        | What it does                                                                                                                     |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `start`       | Pairs when needed, resolves permissions, then connects in the background. `--attach` stays in the terminal.                      |
| `run`         | Like `start`, but stays in the terminal. `--detach` runs it in the background.                                                   |
| `stop`        | Stops the background worker and keeps its pairing.                                                                               |
| `pair`        | Pairs this machine again without a session. Saved permissions carry over only when Studio pairs the same runner at the same URL. |
| `unpair`      | Stops the worker and forgets this project's token.                                                                               |
| `list`        | Lists every project on this machine paired with Studio, with its runner, Studio URL, and background worker.                      |
| `permissions` | Changes saved permissions without pairing again. Needs an interactive terminal.                                                  |
| `build`       | Generates, packs, and uploads a build, then exits. See [Publish builds from CI](/docs/5.x/integrations/ci).                      |
| `push`        | Pushes an OpenAPI spec to a connected runner, which saves it and generates from it. See [Push](#push).                           |

Studio can stop a runner too, from the runner page, the `kubb_stop_runner` MCP tool, or `POST /api/runners/{id}/stop`. The runner exits, keeps its pairing, and `start` connects it again. This needs Kubb 5.34.0 or later.

## Background connection

Run `start` and `stop` from the project folder or any folder inside it. `start` asks its questions, then returns while the worker connects and prints the worker log path. `list` reports the state of every project's worker:

```mermaid
stateDiagram-v2
  state "authentication required" as auth
  [*] --> starting: kubb studio start
  starting --> connected
  connected --> reconnecting: connection lost
  reconnecting --> connected
  reconnecting --> auth: token rejected
  connected --> stopped: kubb studio stop
  auth --> [*]
  stopped --> [*]
```

- One worker owns a project. Stop it before `run`.
- The worker survives a closed terminal and retries temporary failures. Start it again after a crash or reboot.
- When its token is rejected, run `kubb studio pair`, then `kubb studio start`.
- To change the URL or config, stop the worker and start it with the new flags.
- The worker listens on a loopback port derived from the project folder. When `start` reports the port is taken, set [`KUBB_STUDIO_CONTROL_PORT`](/docs/5.x/reference/commands#environment-variables) to a free port.

`kubb studio list` shows one row per paired project, from any folder:

```text [Output]
PROJECT          RUNNER    ORG   STUDIO                   WORKER     PID    UPTIME
~/code/petstore  runner-1  acme  https://studio.kubb.dev  connected  48213  2h 14m
~/code/shop      runner-2  -     http://localhost:3000    stopped    -      -
```

A `-` marks a value Kubb does not know, such as the folder of a project paired before Kubb 5.35.0 that has no saved permissions. When no project is paired, it prints ``No projects are paired with Kubb Studio. Run `kubb studio start` in a project to pair it.``

> [!WARNING]
> Flags only add permissions. To turn one off, run `kubb studio permissions`, then restart without that `--allow-*` flag. A running connection keeps the old permissions until it restarts.

## Options

`start`, `run`, and `pair` take the connection and permission flags. `stop`, `unpair`, `list`, and `permissions` take none, and `build` and `push` each have their own set.

### Connection

| Flag                  | Alias | Default                                                        | What it does                                                                          |
| --------------------- | ----- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `--attach`            | `-a`  |                                                                | `start` only. Stays in this terminal instead of starting the background worker.       |
| `--detach`            | `-d`  |                                                                | `run` only. Starts the background worker instead of staying in this terminal.         |
| `--config <path>`     | `-c`  |                                                                | Config file path, such as `./kubb.staging.ts`                                         |
| `--url <url>`         |       | The Studio the project paired with, else `https://kubb.studio` | Studio URL. Plain `http://` works only for `localhost`, `127.0.0.1`, or `[::1]`.      |
| `--no-open`           |       |                                                                | Skips opening the approval page. A [pairing code](#pair-with-a-code) never opens one. |
| `--log-level <level>` | `-l`  | `info`                                                         | `silent`, `info`, or `verbose`                                                        |

### Permissions {#permissions}

Each `--allow-*` flag grants one permission and is off by default. [Permissions](/docs/5.x/reference/permissions) lists them.

### Build

`build` takes `--config`, `--url`, `--log-level`, and these flags, but no `--allow-*` flag. It signs in with the CI token in `KUBB_TOKEN`, in CI and locally alike. Create the token for the project under **Settings › Integrations › CI** in Studio. The build goes to that project.

| Flag                          | Default  | What it does                                                                                                                          |
| ----------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `--id <id>`                   | Detected | Stable CI runner identity. See [CI runner identity](#ci-runner-identity)                                                              |
| `--base-id <id>`              | Detected | Another CI runner's `--id` to also compare with, such as the base branch's                                                            |
| `--package-version <version>` |          | Exact version. It must be valid semver, new, and higher than the last release. A prerelease such as `2.0.0-beta.1` works              |
| `--bump <part>`               |          | `patch`, `minor`, or `major`: raises the last release                                                                                 |
| `--publish <command>`         |          | Your own command that publishes the build. See [Publish to your own registry](/docs/5.x/integrations/ci#publish-to-your-own-registry) |
| `--published-url <url>`       |          | Required with `--publish`: where it puts the build, as `https://`, `s3://` or `gs://`. `{name}` and `{version}` are filled in         |
| `--json`                      | `false`  | Prints the result as one JSON object                                                                                                  |

Studio names the package after the project, so `build` reads no package name. It picks the version in this order:

1. `--package-version`.
2. `--bump`.
3. `version` in the nearest `package.json` at or above the config's folder, in a project with semver versions. A project with date versions ignores it. When that version already exists, the build fails.
4. A patch bump of the last release, or the next date version in a project with date versions.

A pull request build gets a prerelease such as `1.0.29-pr.42.186` instead. When Studio refuses the version, such as `--bump` in a project with date versions, `build` exits with Studio's message.

`build` generates like `kubb generate`, then runs the formatter, the linter, and `output.postGenerate`. It refuses a tarball over 50 MB. In CI, the CLI refuses a browser pairing and needs stored credentials or a [pairing code](#pair-with-a-code), so use `build` there.

> [!IMPORTANT]
> `build` runs `@kubb/build`, which compiles the package's `dist` files with its own tsdown, so the project needs none. Add it to the project with `npm i -D @kubb/build`, at the same version as `kubb`. See [Prerequisites](/docs/5.x/integrations/ci#prerequisites).

### Push {#push}

`push` sends a new spec to a connected runner, for example from a pipeline after a merge to `main`. The runner saves it, points its `kubb.config.ts` at it, and generates. Studio passes the document on and stores nothing.

> [!CAUTION]
> A push overwrites the spec file in the runner's project and the `input` line of its `kubb.config.ts`. The file is `openapi.yaml`, or `openapi.json` for a JSON document. A named entry, or an index above 0, writes `openapi-<entry>.yaml` or `openapi-<entry>.json`.

```shell [Terminal]
KUBB_TOKEN=<api-key> kubb studio push --runner <runner>
```

Without a path, `push` sends the file set as `input` in `kubb.config.ts`. To send another file, pass its path: `kubb studio push ./openapi.yaml --runner <runner>`. `KUBB_TOKEN` must hold an organization `api` key with `runner:push`. A CI key does not work.

`push` takes `--config`, `--url`, `--log-level`, and these flags:

| Flag                | Default            | What it does                                                                 |
| ------------------- | ------------------ | ---------------------------------------------------------------------------- |
| `--runner <runner>` | `KUBB_RUNNER_ID`   | The runner that takes the spec, by ID or by slug such as `perky-rules-tease` |
| `--entry <name>`    | The runner's first | The `defineConfig` entry on the runner to change and run, by name or index   |
| `--json`            | `false`            | Prints `id`, `status`, `queuePosition`, and `runnerUrl` as one JSON object   |

- Start a CLI runner with `--allow-input-edit`, or set `KUBB_RUNNER_ALLOW_INPUT_EDIT=true` on a Docker runner. A managed runner allows a push already. Any other runner fails the push with status 409.
- Studio accepts a file only, not a URL or a git repository.
- `push` exits once the run is queued. It does not wait for the generation.
- A busy managed runner queues the run. A busy Docker or CLI runner saves the spec, and `push` retries the run for up to 5 minutes.
- An offline runner fails the push with status 503.

## Build output

`--json` prints one object with `id`, `name`, `version`, `integrity`, `url`, `buildIdUrl`, `expiresAt`, and `runnerUrl`. `url` installs the latest release of the package, or this version on a pull request preview, and `buildIdUrl` installs this build by its id.

- It adds `versionUrl` when the build has a name and a version. It installs that version.
- With `--publish`, it adds `publishedUrl`, and `url` is that URL. It has no `versionUrl`.
- It adds `number` and `webUrl` when Studio sends them. The summary then shows the number and a `View` link.
- It adds `changes` and `branchChanges` when a comparison exists. Each holds the `base` build and the file paths in `added`, `modified`, and `deleted`.
- Installing a build needs a separate `registry` API key.

| Field           | Compared with                                                                                                                                                                                                                                                |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `changes`       | The previous build on the same pull request or branch.                                                                                                                                                                                                       |
| `branchChanges` | The latest build of the `--base-id` runner, or of the base branch of a GitHub pull request or GitLab merge request. `branch` names that runner. `baseFound` is `false` when that runner does not exist yet, and `true` when it has no build of this package. |

A failed run prints `{ "status": "failed", "diagnostics": [...] }` instead, with each diagnostic's `code`, `severity`, `message`, `location`, `help`, and `docsUrl`, and exits with `1`.

## CI runner identity

- `--id` is detected on GitHub Actions, GitLab CI, Bitbucket Pipelines, and CircleCI. Other providers need a stable `--id` per branch or pull request. On a pull request run, also pass the base branch's `--id` as `--base-id`.
- Outside CI, `build` uses one identity per machine and config folder, so a local build compares with the previous local one. The runner name shows the machine's hostname and the config folder.
- `--base-id` is detected on GitHub pull requests and GitLab merge requests. `--id` turns off that detection, so also pass `--base-id` to get `branchChanges`.
- A CI runner stays in the project it first built. A token for another project with the same `--id` fails with 409.

## Plugins in Studio {#plugins-in-studio}

Studio builds its plugin list and option forms from [extension manifests](/docs/5.x/reference/kit/manifest). A third-party plugin works without a registry entry once it is installed and ships a manifest with `kind: "plugin"`. Install it with the package manager or [`kubb add`](/docs/5.x/reference/commands/add), then reconnect.

> [!NOTE]
> The runner imports only `@kubb/plugin-*` packages and installed packages whose manifest has `kind: "plugin"`. It refuses any other package name before importing anything.

See [Studio runner](#studio-runner) for where the runner finds extensions.

## Exit codes

| Code  | When                                                                                                                             |
| ----- | -------------------------------------------------------------------------------------------------------------------------------- |
| `0`   | The action succeeds, or `b` hands the connection to the background worker.                                                       |
| `1`   | The action fails.                                                                                                                |
| `2`   | A flag or environment variable is missing or invalid, such as an unset `KUBB_TOKEN` for `kubb studio build`, or an unknown flag. |
| `130` | Ctrl+C or `SIGINT` disconnects a connection that runs in the terminal.                                                           |
| `143` | `SIGTERM` disconnects it.                                                                                                        |

## Less common cases {#less-common-cases}

### CI builds {#studio-ci-builds}

In CI, `kubb studio build` identifies the CI runner and compares the new build with earlier ones. It uploads with `POST /v1/builds` to the `--url` host with `api.` in front, such as `https://api.kubb.studio` for `https://kubb.studio`. A Studio on `localhost` takes it on its own origin. On GitHub Actions, the upload also names the repository and the pull request of the run.

The CLI sends `Prefer: respond-async`. A Studio that stores the build in the background answers `202`, and the CLI polls `GET /v1/builds/{id}` with the CI key until it is stored. It fails when Studio reports that storing failed, or after 5 minutes.

#### GitLab CI

| Pipeline      | CI runner                                          | Compared with                                                                                        |
| ------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Merge request | One runner per merge request                       | `branchChanges`: the target branch's latest build. `changes`: the merge request's previous pipeline. |
| Branch        | One runner per branch, the default branch included | `changes`: the branch's previous pipeline.                                                           |

A merge request build records the head commit of the source branch. Pass `--id` to group runs another way.

### Studio runner {#studio-runner}

When Studio lists a plugin as not installed, check where the runner looks. On connect, it reports each extension with a valid `kubb-extension.json` from:

- The `dependencies` and `devDependencies` in `package.json`.
- The packages `kubb.config.ts` imports.
- The extensions bundled with `kubb`: `@kubb/adapter-oas`, `@kubb/parser-ts`, `@kubb/parser-md`, and `@kubb/plugin-barrel`.

#### Settings forms

- The config's adapter and parsers get a settings form from the `options` in their manifest.
- The runner sends a JSON copy of their options on connect. On generate, Studio's edits merge over the options in `kubb.config.ts`.
- A `null` value unsets an option for that run, so its default applies.
- An extension without a manifest, such as `parserTsx`, is listed without fields.

#### Plugins the runner runs

| Runner                            | Plugins it can run                                                                    |
| --------------------------------- | ------------------------------------------------------------------------------------- |
| `kubb studio` on a local machine  | `@kubb/plugin-*` packages, and installed packages whose manifest has `kind: "plugin"` |
| Docker runner and browser sandbox | Only the packages in their image, with no runtime installs                            |

The runner calls the factory the manifest names in `export`. Config edits follow the same package rule as imports.

Studio also lists [extension registry](/extensions) plugins. A plugin the runner cannot run shows as not installed, with a `kubb add <id>` hint.

### Studio credentials {#studio-credentials}

Credentials, worker state, and the worker log live in [`KUBB_HOME`](/docs/5.x/reference/commands#environment-variables), `~/.kubb` by default. `start` prints the worker log path. A log that reaches 1 MiB moves to `worker.log.1`.

- The CLI keeps one pairing per project: the folder of the Kubb config found by walking up from the current folder, like `kubb generate`, or else the current folder.
- A connected CLI renews its token daily, so it does not pair again. A token from a [pairing code](#pair-with-a-code) renews before it expires.
- Pairing also creates a key that never leaves the machine. It goes in the system keychain (macOS Keychain, Windows Credential Manager, or Secret Service on Linux), or next to the token when no keychain allows access, such as in CI or a container.
- A project paired with an earlier release has no key and keeps working. `kubb studio pair` adds one.
- `stop` waits for a running generation to clean up. An interrupted run does not start again.
