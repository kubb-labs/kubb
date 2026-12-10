---
layout: doc
title: Connect a project to Kubb Studio
description: Pair a local Kubb project with Kubb Studio, choose what Studio may read and write, review generated code in the browser, and keep a runner connected.
outline: [2, 3]
order: 1
navigation:
  title: Kubb Studio
  icon: i-iconoir-cube
---

# Connect a project to Kubb Studio

[Kubb Studio](https://kubb.studio) lets you generate and review your project's code from the browser. `kubb studio start` connects your project as a runner, and pairs it first when needed: Studio sends the job, and Kubb runs on your machine.

`kubb studio` needs Kubb 5.31.0 or later, and Studio refuses older runners. Pick the runner that fits:

| Runner                                                         | Runs on             | Use it for                                                                        |
| -------------------------------------------------------------- | ------------------- | --------------------------------------------------------------------------------- |
| `kubb studio start`                                            | Your machine        | Your own project                                                                  |
| [Docker runner](https://hub.docker.com/r/kubblabs/kubb-runner) | Your infrastructure | A team connection that stays up. An organization admin approves its pairing code. |
| Browser sandbox                                                | Your browser        | A quick trial without an account. The spec stays on your device.                  |
| `kubb studio build`                                            | CI                  | A package per pull request: [CI builds](/docs/5.x/integrations/ci)                |

The Docker image starts with an empty plugin list. Install the extensions your project needs before generating.
See the [Docker runner setup](https://github.com/kubb-labs/kubb/tree/main/docker/runner).

To run Kubb on a paired runner from Claude or another MCP client, see [Connect Claude to Kubb Studio](/docs/5.x/ai/studio).

## Connect your project

Run this in your project folder:

```shell [Terminal]
kubb studio start
```

Approve the pairing code in Studio and answer the permission prompts. The connection then runs in the background, so select the runner in Studio and generate. Each project folder pairs as its own runner. `kubb studio stop` ends the connection, and `kubb studio run` keeps it in the terminal instead.

## Choose permissions {#permissions}

Every permission is off by default. Without any, Studio sees file paths, progress, and a hash of each generated file, and the runner never uploads a local spec. The CLI remembers your answers per project.

| Flag                 | Lets Studio                                                                          |
| -------------------- | ------------------------------------------------------------------------------------ |
| `--allow-read`       | Read generated file contents and diffs.                                              |
| `--allow-read-input` | Read the input spec as Kubb parsed it.                                               |
| `--allow-write`      | Write generated files to your output folder.                                         |
| `--allow-exec`       | Run the formatter, the linter, and `output.postGenerate`. Needs `--allow-write` too. |

See [Permissions](/docs/5.x/reference/permissions) for every flag, such as `--allow-config-edit`.

## Review and save generated files

Connect with both flags to view contents and diffs and write the files to disk:

```shell [Terminal]
kubb studio --allow-read --allow-write
```

- Without `--allow-write`, Kubb stages the files in a temporary folder and leaves your output folder unchanged.
- With `--allow-read`, Studio opens your existing output before you generate, so line comments and HTML previews work at once. Each later generation compares with the previous one.
- The runner keeps recent generations in `node_modules/.cache/kubb`. See [Environment variables](/docs/5.x/reference/commands#environment-variables) for the limits.

## Build from Studio {#build}

Studio can ask a connected runner to build a package. The runner builds it the way `kubb studio build` does in CI. It needs `--allow-write` and the `@kubb/build` package. Formatter, linter, and `output.postGenerate` run only with `--allow-exec`.

- `kubb studio` loads `@kubb/build` from your project. Add it as a devDependency, at the same version as `kubb`, with `npm i -D @kubb/build`. Without it, the build fails with `Missing dependency: @kubb/build`.
- The Docker runner builds only when its image has `@kubb/build`. Without it, the runner refuses the build with `Missing dependency: @kubb/build`.

The runner never holds a long-lived key. It works like GitHub Actions OIDC: Studio sends a short-lived ID token for the run, the runner exchanges it for a CI key that only works for this run, and Studio revokes the key when the run ends.

## Keep a runner connected in the background

```shell [Terminal]
kubb studio start --allow-read   # pair if needed, then connect in the background
kubb studio list                 # check that the worker is connected
kubb studio stop                 # end the background connection
```

See [Background connection](/docs/5.x/reference/commands/studio#background-connection) for worker states, logs, and restarts.

> [!IMPORTANT]
> Without a TTY, the CLI skips the permission prompts, so pass the flags the run needs. In CI it does not pair either, so use [`kubb studio build`](/docs/5.x/integrations/ci) with a CI API key.
